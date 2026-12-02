// Package httpapi serves authenticated runtime and local MCP endpoints.
package httpapi

import (
	"context"
	"crypto/ed25519"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/principals"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/propagation"
)

type (
	principalKey struct{}
	Server       struct {
		HumanLimit    *HumanLimiter
		humanOnce     sync.Once
		Principals    *principals.Registry
		Manifests     *delivery.Store
		StudioURL     string
		StudioClient  *http.Client
		Retirements   *delivery.Store
		E             *engine.Engine
		Log           *slog.Logger
		AccessKey     ed25519.PublicKey
		InternalToken string
		Recorder      *Recorder
	}
)

func closeUpstreamBody(body io.Closer, log *slog.Logger) {
	if err := body.Close(); err != nil && log != nil {
		log.Warn("upstream_body_close_failed")
	}
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	if s.StudioURL != "" {
		path, handler := s.studioRPCHandler()
		mux.Handle(path, handler)
	}
	rpcPath, rpcHandler := s.rpcHandler()
	mux.Handle(rpcPath, rpcHandler)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if s.Recorder != nil {
			status := 200
			if !s.Recorder.CanAccept() {
				status = 503
			}
			writeJSON(w, status, map[string]any{"status": map[bool]string{true: "ready", false: "degraded"}[status == 200], "connectors": "local fixtures only", "run_spool": s.Recorder.Stats()})
			return
		}
		writeJSON(w, 200, map[string]string{"status": "ready", "connectors": "local fixtures only"})
	})
	mux.HandleFunc("POST /v1/manifests", s.loadManifest)
	mux.HandleFunc("POST /v1/principals", s.registerPrincipal)
	mux.HandleFunc("POST /v1/internal/mapping-samples", s.mappingSample)
	mux.Handle("GET /v1/contexts", s.auth(http.HandlerFunc(s.list)))
	mux.Handle("GET /v1/machine/runs/{run_id}", s.auth(http.HandlerFunc(s.machineRun)))
	mux.HandleFunc("POST /v1/contexts/{target}", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.PathValue("target"), ":retire") {
			s.retire(w, r)
			return
		}
		s.auth(http.HandlerFunc(s.run)).ServeHTTP(w, r)
	})
	mux.Handle("POST /v1/ask", s.auth(http.HandlerFunc(s.ask)))
	mux.Handle("POST /mcp", s.auth(http.HandlerFunc(s.mcp)))
	mux.Handle("GET /mcp", s.auth(http.HandlerFunc(s.mcpNoStream)))
	mux.Handle("DELETE /mcp", s.auth(http.HandlerFunc(s.mcpNoStream)))
	return s.secure(canonicalMux(mux))
}

func (s *Server) authenticate(header string) (identity.Principal, error) {
	token, ok := strings.CutPrefix(header, "Bearer ")
	if !ok {
		return identity.Principal{}, errors.New("sign in before running a Context")
	}
	p, err := identity.VerifyAccess(token, s.AccessKey, time.Now())
	if err != nil {
		return p, err
	}
	if p.IsMachine() {
		if s.Principals == nil {
			return identity.Principal{}, principals.ErrUnavailable
		}
		return s.Principals.Authenticate(p)
	}
	s.humanOnce.Do(func() {
		if s.HumanLimit == nil {
			s.HumanLimit, _ = NewHumanLimiter(100, 200)
		}
	})
	if !s.HumanLimit.allow(p.Subject) {
		return identity.Principal{}, ErrHumanRateLimited
	}
	return p, nil
}

func (s *Server) auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, err := s.authenticate(r.Header.Get("Authorization"))
		if err != nil {
			switch {
			case errors.Is(err, principals.ErrUnavailable):
				fail(w, 503, "principal_registry_unavailable", "Machine access is synchronizing; retry shortly", "")
			case errors.Is(err, principals.ErrRateLimited), errors.Is(err, ErrHumanRateLimited):
				w.Header().Set("Retry-After", "1")
				fail(w, 429, "rate_limited", "This identity has reached its runtime request limit; retry shortly", "")
			case errors.Is(err, principals.ErrDenied):
				fail(w, 403, "principal_forbidden", "This app or agent does not have an active matching grant", "")
			default:
				fail(w, 401, "unauthenticated", "Your session expired; sign in again", "")
			}
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), principalKey{}, p)))
	})
}

func principal(r *http.Request) identity.Principal {
	p, _ := r.Context().Value(principalKey{}).(identity.Principal)
	return p
}

func decode(w http.ResponseWriter, r *http.Request, v any) error {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256<<10))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return err
	}
	if err := d.Decode(&struct{}{}); err != io.EOF {
		return errors.New("expected one JSON object")
	}
	return nil
}

func (s *Server) list(w http.ResponseWriter, r *http.Request) {
	type item struct {
		ID      string `json:"id"`
		Name    string `json:"name"`
		Version string `json:"version"`
	}
	out := []item{}
	for _, m := range s.E.Contexts(principal(r)) {
		out = append(out, item{m.ContextID, m.Name, m.Version})
	}
	writeJSON(w, 200, out)
}

func (s *Server) loadManifest(w http.ResponseWriter, r *http.Request) {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || s.InternalToken == "" || subtle.ConstantTimeCompare([]byte(token), []byte(s.InternalToken)) != 1 {
		fail(w, 401, "unauthenticated", "Service identity required", "")
		return
	}
	var m manifest.Manifest
	if err := decode(w, r, &m); err != nil {
		fail(w, 400, "invalid_manifest", "Manifest does not match the runtime contract", "")
		return
	}
	if s.Manifests == nil {
		fail(w, 503, "manifest_storage_unavailable", "Manifest storage is unavailable; retry after recovery", "")
		return
	}
	if err := s.E.LoadDurable(m, func(candidate manifest.Manifest) error { return persistManifest(s.Manifests, candidate) }); err != nil {
		if errors.Is(err, engine.ErrSensitiveOutput) {
			fail(w, 422, "sensitive_output_restricted", engine.SensitiveOutputMessage, "")
			return
		}
		if errors.Is(err, ErrManifestStorage) {
			fail(w, 503, "manifest_storage_unavailable", "The Manifest could not be stored; retry after recovery", "")
			return
		}
		s.Log.Warn("manifest_rejected", "context_id", m.ContextID, "version", m.Version, "code", "invalid_manifest")
		fail(w, 422, "invalid_manifest", err.Error(), "")
		return
	}
	s.Log.Info("manifest_loaded", "context_id", m.ContextID, "version", m.Version, "status", m.Status)
	writeJSON(w, 200, map[string]string{"context_id": m.ContextID, "version": m.Version, "status": "loaded"})
}

var ErrRunStorage = errors.New("run history storage is unavailable")

// runPackage is the shared use case for REST, Connect/gRPC and MCP transports.
func (s *Server) runPackage(ctx context.Context, p identity.Principal, id string, req engine.Request, resolve bool, question string) (*engine.Result, error) {
	if resolve && s.Recorder == nil {
		return nil, ErrRunStorage
	}
	if s.Recorder != nil && !s.Recorder.CanAccept() {
		s.Recorder.MarkBackpressure()
		return nil, ErrRunStorage
	}
	result, err := s.E.Run(ctx, id, req, p)
	if err != nil {
		return nil, err
	}
	if !resolve {
		result.Wording = wording(result)
	}
	if err = s.record(result, req, p, question); err != nil {
		return nil, fmt.Errorf("%w: record could not be persisted", ErrRunStorage)
	}
	s.Log.Info("context_run_completed", "context_id", id, "version", result.Context.Version, "run_id", result.RunID, "trace_id", result.TraceID, "actor_id", p.Subject, "subject_id", p.PreviewAs, "preview", p.PreviewAs != "", "outcome_status", result.Outcome.Status, "outcome_type", result.Outcome.Type, "duration_ms", float64(result.Total.Microseconds())/1000, "mode", mode(req))
	if resolve {
		projected, err := projectAgentPackage(result)
		var budget *AgentBudgetError
		if errors.As(err, &budget) {
			budget.Machine = p.IsMachine()
		}
		return projected, err
	}
	return result, nil
}

func (s *Server) execute(w http.ResponseWriter, r *http.Request, id string, req engine.Request, resolve bool, question string) {
	result, err := s.runPackage(r.Context(), principal(r), id, req, resolve, question)
	if err != nil {
		code, kind, message := runtimeError(err)
		var budget *AgentBudgetError
		if errors.As(err, &budget) {
			w.Header().Set("Link", "<"+budget.FullRunPath()+">; rel=\"alternate\"")
		}
		fail(w, code, kind, message, "")
		s.Log.Warn("context_run_rejected", "context_id", id, "code", kind)
		return
	}
	writeJSON(w, 200, result)
}

func runtimeError(err error) (int, string, string) {
	var budget *AgentBudgetError
	if errors.As(err, &budget) {
		return 413, "agent_package_too_large", budget.Error()
	}
	switch {
	case errors.Is(err, engine.ErrNumericPrecision):
		return 422, "numeric_precision_unsupported", engine.ErrNumericPrecision.Error()
	case errors.Is(err, ErrRunStorage):
		return 503, "run_storage_unavailable", "Run history storage is full or unavailable; try again after recovery"
	case errors.Is(err, engine.ErrRetired):
		return 410, "context_retired", "This Context is retired; choose another Live Context"
	case errors.Is(err, engine.ErrForbidden):
		return 403, "forbidden", "Your account cannot access this Context or its data; ask the Context owner to grant access"
	case errors.Is(err, engine.ErrUnknownContext):
		return 404, "context_unavailable", err.Error()
	case errors.Is(err, context.DeadlineExceeded):
		return 504, "timeout", "The Context timed out; retry the request"
	case errors.Is(err, context.Canceled):
		return 499, "canceled", "The request was canceled"
	case strings.Contains(err.Error(), "evaluation failed"):
		return 500, "evaluation_failed", "The approved rules could not run; contact the Context owner"
	default:
		return 400, "invalid_request", err.Error()
	}
}

func mode(req engine.Request) string {
	if req.Mode == "" {
		return "live"
	}
	return req.Mode
}

func wording(r *engine.Result) string {
	if r.Outcome.Type != "eligibility" {
		switch r.Outcome.Status {
		case "not_applicable":
			return "The approved rules do not apply to this request."
		case "cant_decide":
			return "Can't decide: a required fact is missing. Contact the owner shown below."
		default:
			if items, ok := r.Outcome.Value.([]string); ok {
				return "Required items: " + strings.Join(items, "; ")
			}
			return fmt.Sprint(r.Outcome.Value)
		}
	}
	switch r.Outcome.Value {
	case "yes":
		return "Yes, this request meets the approved rules."
	case "yes_with_conditions":
		return fmt.Sprintf("Yes, this request meets the approved rules, with %d conditions.", len(r.Conditions))
	case "no":
		return "No, this request does not meet the approved rules."
	default:
		return "Can't decide: a required fact is missing. Contact the owner shown below."
	}
}

func (s *Server) record(result *engine.Result, req engine.Request, p identity.Principal, question string) error {
	if s.Recorder != nil {
		employee := req.EmployeeID
		if employee == "" {
			employee = p.EmployeeID
		}
		if result.SensitiveInputs {
			question = "[redacted: sensitive question inputs]"
		}
		return s.Recorder.Submit(Record{Package: result, CallerID: p.Subject, EmployeeID: employee, Mode: mode(req), Question: question, LatencyMS: float64(result.Total.Microseconds()) / 1000})
	}
	return nil
}

func (s *Server) run(w http.ResponseWriter, r *http.Request) {
	target := r.PathValue("target")
	id, resolve := strings.CutSuffix(target, ":resolve")
	if !resolve {
		var ok bool
		id, ok = strings.CutSuffix(target, ":run")
		if !ok {
			fail(w, 404, "not_found", "Use :run or :resolve", "")
			return
		}
	}
	var req engine.Request
	if err := decode(w, r, &req); err != nil {
		fail(w, 400, "invalid_request", "Send employee_id and structured inputs as JSON", "")
		return
	}
	s.execute(w, r, id, req, resolve, "")
}

type AskRequest struct {
	Question   string         `json:"question"`
	EmployeeID string         `json:"employee_id,omitempty"`
	Inputs     map[string]any `json:"inputs,omitempty"`
	ContextID  string         `json:"context_id,omitempty"`
	Mode       string         `json:"mode,omitempty"`
	Version    string         `json:"version,omitempty"`
}

var (
	leaveDays  = regexp.MustCompile(`(?i)(\d+)\s+days?(?:\s+of)?\s+leave`)
	abroadDays = regexp.MustCompile(`(?i)(?:abroad|dubai|london|singapore|paris|tokyo)(?:\s+for)?\s+(\d+)\s+days?`)
	isoDate    = regexp.MustCompile(`\b(20\d\d-\d\d-\d\d)\b`)
	shortDate  = regexp.MustCompile(`(?i)\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(20\d\d))?\b`)
)

func askContextID(a AskRequest) string {
	id := a.ContextID
	q := strings.ToLower(a.Question)
	if id == "" {
		id = "ctx_pl_elig"
		if strings.Contains(q, "abroad") || strings.Contains(q, "work from") || strings.Contains(q, "remote") || strings.Contains(q, "dubai") || strings.Contains(q, "london") || strings.Contains(q, "singapore") || strings.Contains(q, "paris") || strings.Contains(q, "tokyo") {
			id = "ctx_wfa"
		}
	}
	return id
}

func (s *Server) prepareAsk(a AskRequest, p identity.Principal) (string, engine.Request, error) {
	if a.ContextID == "" && p.IsMachine() {
		contexts := s.E.Contexts(p)
		if len(contexts) == 1 {
			a.ContextID = contexts[0].ContextID
		} else {
			return "", engine.Request{}, errors.New("select a permitted Context tool or send context_id explicitly")
		}
	}
	id := askContextID(a)
	schema, err := s.E.ReaderShape(id, engine.Request{Mode: a.Mode, Version: a.Version}, p)
	if err != nil {
		return "", engine.Request{}, err
	}
	started := time.Now()
	selected, run, err := parseAsk(a, p, schema)
	if err == nil && a.Inputs == nil {
		run.QuestionRead = true
		run.QuestionReadMS = float64(time.Since(started).Nanoseconds()) / 1e6
	}
	return selected, run, err
}

func parseAsk(a AskRequest, p identity.Principal, schema map[string]any) (string, engine.Request, error) {
	id := askContextID(a)
	q := strings.ToLower(a.Question)
	properties, _ := schema["properties"].(map[string]any)
	has := func(field string) bool { _, ok := properties[field]; return ok }

	req := engine.Request{EmployeeID: a.EmployeeID, Inputs: a.Inputs, Mode: a.Mode, Version: a.Version}

	named := ""
	matches := 0
	for name, employee := range map[string]string{"priya": "E1042", "rahul": "E1107", "arjun": "E1219", "meera": "E1301"} {
		if strings.Contains(q, name) || strings.Contains(q, strings.ToLower(employee)) {
			named = employee
			matches++
		}
	}
	if matches > 1 {
		return "", req, errors.New("choose one employee in the understood inputs before running")
	}
	// Name resolution must happen even when the BFF supplies a default employee.
	// Attenuated preview and asker tokens cannot silently answer for themselves
	// when the text explicitly requests a different person.
	if named != "" && named != p.EmployeeID && !p.CanUseEmployee(named) {
		return "", req, engine.ErrForbidden
	}
	if req.EmployeeID == "" {
		req.EmployeeID = p.EmployeeID
	}
	if named != "" && (a.Inputs == nil || a.EmployeeID == "") {
		req.EmployeeID = named
	}

	if req.Inputs != nil {
		return id, req, nil
	}
	req.Inputs = map[string]any{}
	if m := leaveDays.FindStringSubmatch(q); m != nil && has("days") {
		n, _ := strconv.Atoi(m[1])
		req.Inputs["days"] = float64(n)
	}
	if m := isoDate.FindStringSubmatch(q); m != nil && has("start_date") {
		req.Inputs["start_date"] = m[1]
	} else if m := shortDate.FindStringSubmatch(q); m != nil && has("start_date") {
		year := time.Now().UTC().Year()
		if m[3] != "" {
			year, _ = strconv.Atoi(m[3])
		}
		months := map[string]int{"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12}
		day, _ := strconv.Atoi(m[1])
		req.Inputs["start_date"] = fmt.Sprintf("%04d-%02d-%02d", year, months[m[2]], day)
	}
	if has("abroad_days") || has("destination") {
		if m := abroadDays.FindStringSubmatch(q); m != nil && has("abroad_days") {
			n, _ := strconv.Atoi(m[1])
			req.Inputs["abroad_days"] = float64(n)
		}
		for _, city := range []string{"Dubai", "London", "Singapore", "Paris", "Tokyo"} {
			if strings.Contains(q, strings.ToLower(city)) && has("destination") {
				req.Inputs["destination"] = city
			}
		}
	}
	required, _ := schema["required"].([]any)
	labels := map[string]string{"days": "leave duration", "start_date": "start date", "abroad_days": "time abroad", "destination": "destination"}
	missing := []string{}
	for _, field := range required {
		key, _ := field.(string)
		if _, exists := req.Inputs[key]; !exists {
			label := labels[key]
			if label == "" {
				label = strings.ReplaceAll(key, "_", " ")
			}
			missing = append(missing, label)
		}
	}
	if len(missing) > 0 {
		return "", req, fmt.Errorf("specify %s or edit the understood inputs", strings.Join(missing, ", "))
	}
	return id, req, nil
}

func (s *Server) ask(w http.ResponseWriter, r *http.Request) {
	var a AskRequest
	if err := decode(w, r, &a); err != nil || len(a.Question) > 4096 {
		fail(w, 400, "invalid_request", "Send a question under 4096 characters", "")
		return
	}
	id, req, err := s.prepareAsk(a, principal(r))
	if err != nil {
		if errors.Is(err, engine.ErrForbidden) {
			fail(w, 403, "forbidden", "Your account cannot ask about that employee; ask about the current employee", "")
			return
		}
		if errors.Is(err, engine.ErrUnknownContext) || errors.Is(err, engine.ErrRetired) {
			status, code, message := runtimeError(err)
			fail(w, status, code, message, "")
			return
		}
		fail(w, 422, "needs_clarification", err.Error(), "")
		return
	}
	s.execute(w, r, id, req, false, a.Question)
}

func (s *Server) secure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		state := &responseState{}
		w = trackCommit(w, state)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'none'")
		ctx := otel.GetTextMapPropagator().Extract(r.Context(), propagation.HeaderCarrier(r.Header))
		ctx, span := otel.Tracer("contextstudio/http").Start(ctx, "http.request")
		defer span.End()
		ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		if span.SpanContext().IsValid() {
			w.Header().Set("X-Trace-Id", span.SpanContext().TraceID().String())
		}
		ensureCorrelation(w)
		ctx = context.WithValue(ctx, responseStateKey{}, state)
		request := r.WithContext(ctx)
		defer func() {
			if recovered := recover(); recovered != nil {
				s.recoverRequest(w, request, state, recovered)
			}
		}()
		next.ServeHTTP(w, request)
		span.SetAttributes(attribute.String("http.route", request.Pattern), attribute.String("http.method", r.Method))
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	raw, err := json.Marshal(v)
	if err != nil {
		code = 500
		raw, _ = json.Marshal(contracts.ApiError{Code: "response_contract_error", Message: "The runtime could not encode this package; contact the platform administrator", TraceId: ensureCorrelation(w)})
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_, _ = w.Write(append(raw, '\n'))
}

func fail(w http.ResponseWriter, status int, code, message, trace string) {
	if trace == "" {
		trace = ensureCorrelation(w)
	} else {
		w.Header().Set("X-Trace-Id", trace)
	}
	writeJSON(w, status, contracts.ApiError{Code: code, Message: message, TraceId: trace})
}
