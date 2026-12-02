package httpapi

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/principals"
)

func (s *Server) registerPrincipal(w http.ResponseWriter, r *http.Request) {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || s.InternalToken == "" || subtle.ConstantTimeCompare([]byte(token), []byte(s.InternalToken)) != 1 {
		fail(w, 401, "unauthenticated", "Service identity required", "")
		return
	}
	if s.Principals == nil {
		fail(w, 503, "principal_registry_unavailable", "Machine access registry is unavailable", "")
		return
	}
	var grant contracts.MachinePrincipalGrant
	if err := decode(w, r, &grant); err != nil {
		fail(w, 400, "invalid_principal", "Grant does not match the machine principal contract", "")
		return
	}
	if err := s.Principals.Upsert(grant); err != nil {
		if errors.Is(err, principals.ErrStorage) {
			fail(w, 503, "principal_storage_unavailable", "The grant could not be stored; retry after recovery", "")
		} else if errors.Is(err, principals.ErrStale) {
			fail(w, 409, "stale_grant", err.Error(), "")
		} else {
			fail(w, 422, "invalid_principal", "The machine grant could not be persisted or validated", "")
		}
		return
	}
	s.Log.Info("machine_grant_registered", "principal_id", grant.Id, "kind", grant.Kind, "grant_version", grant.GrantVersion, "active", grant.Active)
	writeJSON(w, 200, map[string]any{"id": grant.Id, "grant_version": grant.GrantVersion, "status": "synchronized"})
}

// StartPrincipalSync keeps the control-plane mirror fresh without putting Studio
// or a database call on an authenticated run's execution path.
func StartPrincipalSync(ctx context.Context, registry *principals.Registry, url, token string, log *slog.Logger) {
	if url == "" {
		return
	}
	fetch := func(ctx context.Context) ([]contracts.MachinePrincipalGrant, error) {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimSuffix(url, "/")+"/v1/internal/principals", nil)
		if err != nil {
			return nil, err
		}
		request.Header.Set("Authorization", "Bearer "+token)
		response, err := (&http.Client{Timeout: 2 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(request)
		if err != nil {
			return nil, err
		}
		defer closeUpstreamBody(response.Body, log)
		if response.StatusCode != 200 {
			return nil, errors.New("principal snapshot unavailable")
		}
		decoder := json.NewDecoder(io.LimitReader(response.Body, 2<<20))
		decoder.DisallowUnknownFields()
		var grants []contracts.MachinePrincipalGrant
		if err = decoder.Decode(&grants); err != nil {
			return nil, err
		}
		return grants, nil
	}
	go func() {
		for {
			if ctx.Err() != nil {
				return
			}
			err := registry.Synchronize(ctx, fetch)
			if err != nil {
				log.Warn("machine_registry_sync_pending")
			}
			delay := 30 * time.Second
			if !registry.Ready() {
				delay = time.Second
			}
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
		}
	}()
}
