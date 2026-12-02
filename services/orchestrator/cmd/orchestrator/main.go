package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/httpapi"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/observability"
	"contextstudio/orchestrator/internal/principals"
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
		return fmt.Errorf("iNTERNAL_SERVICE_TOKEN must contain at least 24 characters")
	}
	manifests, err := manifest.LoadDir(env("MANIFEST_DIR", "manifests"), pub)
	if err != nil {
		return err
	}
	liveDir := env("DATA_DIR", "testdata")
	testDir := env("TEST_DATA_DIR", "../../.local/test-data")
	livePath, err := filepath.EvalSymlinks(liveDir)
	if err != nil {
		return err
	}
	testPath, err := filepath.EvalSymlinks(testDir)
	if err != nil {
		return err
	}
	livePath, _ = filepath.Abs(livePath)
	testPath, _ = filepath.Abs(testPath)
	if livePath == testPath {
		return fmt.Errorf("dATA_DIR and TEST_DATA_DIR must be separate directories")
	}
	sources, err := gateway.LoadDir(liveDir)
	if err != nil {
		return err
	}
	testSources, err := gateway.LoadDir(testDir)
	if err != nil {
		return err
	}
	compiler, err := rules.NewCompiler()
	if err != nil {
		return err
	}
	gw := gateway.NewWithTestSources(800*time.Millisecond, 30*time.Second, sources, testSources)
	if raw := os.Getenv("DATA_MAX_STALENESS_SECONDS"); raw != "" {
		var seconds map[string]float64
		if err = json.Unmarshal([]byte(raw), &seconds); err != nil {
			return err
		}
		ages := map[string]time.Duration{}
		for source, value := range seconds {
			if value < 0 || math.IsNaN(value) || math.IsInf(value, 0) || value > 86400 {
				return fmt.Errorf("freshness seconds must be between 0 and 86400")
			}
			ages[source] = time.Duration(value * float64(time.Second))
		}
		if err = gw.SetMaxStaleness(ages); err != nil {
			return err
		}
	}
	eng := engine.New(gw, compiler, pub)
	for _, m := range manifests {
		if err := eng.Load(m); err != nil {
			return err
		}
		log.Info("manifest_ready", "context_id", m.ContextID, "version", m.Version)
	}
	spoolDir := env("RUN_SPOOL_DIR", "../../.local/run-spool")
	spoolKey, keyErr := base64.StdEncoding.DecodeString(os.Getenv("RUN_SPOOL_KEY"))
	if keyErr != nil || len(spoolKey) != 32 {
		return fmt.Errorf("rUN_SPOOL_KEY must be a base64 encoded 32-byte key")
	}
	storedManifests, err := delivery.Open(env("MANIFEST_STORE_DIR", filepath.Join(spoolDir, "manifests")), spoolKey, 64*1024*1024)
	if err != nil {
		return err
	}
	defer func() {
		if err := storedManifests.Close(); err != nil {
			log.Error("manifest_store_close_failed")
		}
	}()
	if err = httpapi.RestoreManifests(eng, storedManifests); err != nil {
		return err
	}
	retirements, err := delivery.Open(env("RUN_STATE_DIR", filepath.Join(spoolDir, "retirements")), spoolKey, 1024*1024)
	if err != nil {
		return err
	}
	defer func() {
		if err := retirements.Close(); err != nil {
			log.Error("retirement_store_close_failed")
		}
	}()
	if err = httpapi.RestoreRetirements(eng, retirements); err != nil {
		return err
	}
	principalStore, err := delivery.Open(env("PRINCIPAL_STORE_DIR", filepath.Join(spoolDir, "principals")), spoolKey, 64*1024*1024)
	if err != nil {
		return err
	}
	defer func() {
		if err := principalStore.Close(); err != nil {
			log.Error("principal_store_close_failed")
		}
	}()
	registry, err := principals.Open(principalStore)
	if err != nil {
		return err
	}
	syncCtx, stopSync := context.WithCancel(context.Background())
	defer stopSync()
	httpapi.StartPrincipalSync(syncCtx, registry, os.Getenv("STUDIO_API_URL"), token, log)
	var recorder *httpapi.Recorder
	if url := os.Getenv("STUDIO_API_URL"); url != "" {
		key, err := base64.StdEncoding.DecodeString(os.Getenv("RUN_SPOOL_KEY"))
		if err != nil {
			return fmt.Errorf("rUN_SPOOL_KEY must be base64 encoded")
		}
		max := int64(64 * 1024 * 1024)
		if value := os.Getenv("RUN_SPOOL_MAX_BYTES"); value != "" {
			max, err = strconv.ParseInt(value, 10, 64)
			if err != nil {
				return err
			}
		}
		recorder, err = httpapi.NewRecorder(url, token, log, env("RUN_SPOOL_DIR", "../../.local/run-spool"), key, max)
		if err != nil {
			return err
		}
	} else {
		log.Warn("run_persistence_unconfigured", "message", "Set STUDIO_API_URL to retain run history")
	}
	humanRate, err := strconv.Atoi(env("HUMAN_RATE_LIMIT_PER_SECOND", "100"))
	if err != nil {
		return fmt.Errorf("hUMAN_RATE_LIMIT_PER_SECOND must be an integer")
	}
	humanBurst, err := strconv.Atoi(env("HUMAN_RATE_BURST", "200"))
	if err != nil {
		return fmt.Errorf("hUMAN_RATE_BURST must be an integer")
	}
	humanLimit, err := httpapi.NewHumanLimiter(humanRate, humanBurst)
	if err != nil {
		return err
	}
	protocols := new(http.Protocols)
	protocols.SetHTTP1(true)
	protocols.SetUnencryptedHTTP2(true)
	srv := &http.Server{Addr: env("ADDR", ":8080"), Handler: (&httpapi.Server{HumanLimit: humanLimit, E: eng, Log: log, AccessKey: access, InternalToken: token, Recorder: recorder, Retirements: retirements, Manifests: storedManifests, Principals: registry, StudioURL: os.Getenv("STUDIO_API_URL")}).Routes(), Protocols: protocols, HTTP2: &http.HTTP2Config{MaxConcurrentStreams: 100}, ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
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
