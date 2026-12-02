package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/identity"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

var publicRunID = regexp.MustCompile(`^run_[a-zA-Z0-9_-]{1,100}$`)

// Machine history is a read-model request to Studio, never a re-evaluation. The
// current local grant is checked before proxying; Studio rechecks the current
// DB grant plus exact caller/context/domain/employee ownership under RLS.
func (s *Server) machineRun(w http.ResponseWriter, r *http.Request) {
	principal := principal(r)
	if !principal.IsMachine() {
		fail(w, 403, "machine_identity_required", "Use a current app or agent access token", "")
		return
	}
	id := r.PathValue("run_id")
	if !publicRunID.MatchString(id) {
		fail(w, 400, "invalid_run_id", "Choose a valid saved run", "")
		return
	}
	if s.StudioURL == "" {
		fail(w, 503, "run_history_unavailable", "Run history delivery is unavailable; retry after recovery", "")
		return
	}
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, strings.TrimSuffix(s.StudioURL, "/")+"/v1/machine/runs/"+id, nil)
	if err != nil {
		fail(w, 503, "run_history_unavailable", "Run history is unavailable", "")
		return
	}
	request.Header.Set("Authorization", r.Header.Get("Authorization"))
	otel.GetTextMapPropagator().Inject(r.Context(), propagation.HeaderCarrier(request.Header))
	client := http.Client{Timeout: 2 * time.Second}
	if s.StudioClient != nil {
		client = *s.StudioClient
	}
	client.Timeout = 2 * time.Second
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	response, err := client.Do(request)
	if err != nil {
		fail(w, 503, "run_history_unavailable", "Run history delivery is unavailable; retry after recovery", "")
		return
	}
	defer closeUpstreamBody(response.Body, s.Log)
	if response.StatusCode != 200 {
		switch response.StatusCode {
		case 401:
			fail(w, 401, "unauthenticated", "Refresh this client's access token", "")
		case 403, 404:
			fail(w, 403, "run_forbidden", "This saved run is not available to the current client and scopes; delivery may still be pending", "")
		default:
			fail(w, 503, "run_history_unavailable", "Run history delivery is unavailable; retry after recovery", "")
		}
		return
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, (2<<20)+1))
	if err != nil || len(raw) > 2<<20 {
		fail(w, 502, "invalid_run_package", "The saved package could not be retrieved completely", "")
		return
	}
	var dto contracts.ContextPackage
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&dto) != nil || decoder.Decode(new(any)) != io.EOF || dto.RunId != id || dto.CallerId != principal.Subject || dto.CallerKind != principal.CallerKind || dto.Mode != "live" || !identity.Contains(principal.AllowedContexts, dto.Context.Id) {
		fail(w, 502, "invalid_run_package", "Run history returned a package outside its authenticated contract", "")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(200)
	_, _ = w.Write(raw)
}
