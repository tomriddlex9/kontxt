package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/httpapi"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/observability"
	"contextstudio/orchestrator/internal/rules"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
func run(log *slog.Logger) error {
	shutdown, err := observability.Configure(context.Background())
	if err != nil {
		return err
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = shutdown(ctx)
	}()
	if os.Getenv("LOCAL_FIXTURES") != "true" {
		return fmt.Errorf("set LOCAL_FIXTURES=true explicitly; production connectors are not configured")
	}
	pub, err := identity.LoadPublicKey(env("MANIFEST_PUBLIC_KEY_FILE", "../../.local/keys/manifest-public.pem"))
	if err != nil {
		return fmt.Errorf("manifest public key: %w", err)
	}
	access, err := identity.LoadPublicKey(env("ACCESS_PUBLIC_KEY_FILE", "../../.local/keys/access-public.pem"))
	if err != nil {
		return fmt.Errorf("access public key: %w", err)
	}
	token := os.Getenv("INTERNAL_SERVICE_TOKEN")
	if len(token) < 24 {
		return fmt.Errorf("INTERNAL_SERVICE_TOKEN must contain at least 24 characters")
	}
	manifests, err := manifest.LoadDir(env("MANIFEST_DIR", "manifests"), pub)
	if err != nil {
		return err
	}
	sources, err := gateway.LoadDir(env("DATA_DIR", "testdata"))
	if err != nil {
		return err
	}
	compiler, err := rules.NewCompiler()
	if err != nil {
		return err
	}
	eng := engine.New(gateway.New(800*time.Millisecond, 30*time.Second, sources...), compiler, pub)
	for _, m := range manifests {
		if err := eng.Load(m); err != nil {
			return err
		}
		log.Info("manifest_ready", "context_id", m.ContextID, "version", m.Version)
	}
	var recorder *httpapi.Recorder
	if url := os.Getenv("STUDIO_API_URL"); url != "" {
		recorder = httpapi.NewRecorder(url, token, log)
	} else {
		log.Warn("run_persistence_unconfigured", "message", "Set STUDIO_API_URL to retain run history")
	}
	srv := &http.Server{Addr: env("ADDR", ":8080"), Handler: (&httpapi.Server{E: eng, Log: log, AccessKey: access, InternalToken: token, Recorder: recorder}).Routes(), ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	errs := make(chan error, 1)
	go func() {
		log.Info("runtime_listening", "addr", srv.Addr, "connector_mode", "local_fixtures")
		errs <- srv.ListenAndServe()
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	defer signal.Stop(stop)
	select {
	case err := <-errs:
		if err != http.ErrServerClosed {
			return err
		}
	case <-stop:
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	if recorder != nil {
		recorder.Close(ctx)
	}
	return nil
}
func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil)).With("service", "orchestrator", "environment", env("APP_ENV", "local"))
	if err := run(log); err != nil {
		log.Error("startup_failed", "error", err.Error())
		os.Exit(1)
	}
}
