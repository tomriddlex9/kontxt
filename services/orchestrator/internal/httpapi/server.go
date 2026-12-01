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
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

type principalKey struct{}
type Server struct {
	E             *engine.Engine
	Log           *slog.Logger
	AccessKey     ed25519.PublicKey
	InternalToken string
	Recorder      *Recorder
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]string{"status": "ready", "connectors": "local fixtures only"})
	})
	mux.HandleFunc("POST /v1/manifests", s.loadManifest)
	mux.Handle("GET /v1/contexts", s.auth(http.HandlerFunc(s.list)))
	mux.Handle("POST /v1/contexts/{target}", s.auth(http.HandlerFunc(s.run)))
	mux.Handle("POST /v1/ask", s.auth(http.HandlerFunc(s.ask)))
	mux.Handle("POST /mcp", s.auth(http.HandlerFunc(s.mcp)))
	return s.secure(mux)
}
func (s *Server) auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok {
			fail(w, 401, "unauthenticated", "Sign in before running a Context", "")
			return
		}
		p, err := identity.VerifyAccess(token, s.AccessKey, time.Now())
		if err != nil {
			fail(w, 401, "unauthenticated", "Your session expired; sign in again", "")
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
	if err := s.E.Load(m); err != nil {
		s.Log.Warn("manifest_rejected", "context_id", m.ContextID, "version", m.Version, "error", err.Error())
		fail(w, 422, "invalid_manifest", err.Error(), "")
		return
	}
	s.Log.Info("manifest_loaded", "context_id", m.ContextID, "version", m.Version, "status", m.Status)
	writeJSON(w, 200, map[string]string{"context_id": m.ContextID, "version": m.Version, "status": "loaded"})
}
func (s *Server) execute(w http.ResponseWriter, r *http.Request, id string, req engine.Request, resolve bool, question string) {
	p := principal(r)
	result, err := s.E.Run(r.Context(), id, req, p)
	if err != nil {
		code := 400
		kind := "invalid_request"
		message := err.Error()
		if errors.Is(err, engine.ErrForbidden) {
			code = 403
			kind = "forbidden"
			message = "Your role cannot run this Context for that employee"
		} else if errors.Is(err, engine.ErrUnknownContext) {
			code = 404
			kind = "context_unavailable"
		} else if strings.Contains(message, "evaluation failed") {
			code = 500
			kind = "evaluation_failed"
			message = "The approved rules could not run; contact the Context owner"
		}
		fail(w, code, kind, message, "")
		s.Log.Warn("context_run_rejected", "context_id", id, "code", kind)
		return
	}
	if !resolve {
		result.Wording = wording(result)
	}
	s.record(result, req, p, question)
	s.Log.Info("context_run_completed", "context_id", id, "version", result.Context.Version, "run_id", result.RunID, "trace_id", result.TraceID, "outcome_status", result.Outcome.Status, "outcome_type", result.Outcome.Type, "duration_ms", float64(result.Total.Microseconds())/1000, "mode", mode(req))
	writeJSON(w, 200, result)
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
func (s *Server) record(result *engine.Result, req engine.Request, p identity.Principal, question string) {
	if s.Recorder != nil {
		employee := req.EmployeeID
		if employee == "" {
			employee = p.EmployeeID
		}
		s.Recorder.Submit(Record{Package: result, CallerID: p.Subject, EmployeeID: employee, Mode: mode(req), Question: question, LatencyMS: float64(result.Total.Microseconds()) / 1000})
	}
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

var leaveDays = regexp.MustCompile(`(?i)(\d+)\s+days?(?:\s+of)?\s+leave`)
var abroadDays = regexp.MustCompile(`(?i)(?:abroad|dubai|london|singapore|paris|tokyo)(?:\s+for)?\s+(\d+)\s+days?`)
var isoDate = regexp.MustCompile(`\b(20\d\d-\d\d-\d\d)\b`)
var shortDate = regexp.MustCompile(`(?i)\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(20\d\d))?\b`)

func parseAsk(a AskRequest, p identity.Principal) (string, engine.Request, error) {
	id := a.ContextID
	q := strings.ToLower(a.Question)
	if id == "" {
		id = "ctx_pl_elig"
		if strings.Contains(q, "abroad") || strings.Contains(q, "work from") || strings.Contains(q, "remote") || strings.Contains(q, "dubai") || strings.Contains(q, "london") || strings.Contains(q, "singapore") || strings.Contains(q, "paris") || strings.Contains(q, "tokyo") {
			id = "ctx_wfa"
		}
	}
	req := engine.Request{EmployeeID: a.EmployeeID, Inputs: a.Inputs, Mode: a.Mode, Version: a.Version}
	if req.EmployeeID == "" {
		req.EmployeeID = p.EmployeeID
		matches := 0
		for name, employee := range map[string]string{"priya": "E1042", "rahul": "E1107", "arjun": "E1219", "meera": "E1301"} {
			if strings.Contains(q, name) {
				req.EmployeeID = employee
				matches++
			}
		}
		if matches > 1 {
			return "", req, errors.New("Choose one employee in the understood inputs before running")
		}
	}
	if req.Inputs != nil {
		return id, req, nil
	}
	req.Inputs = map[string]any{}
	if m := leaveDays.FindStringSubmatch(q); m != nil {
		n, _ := strconv.Atoi(m[1])
		req.Inputs["days"] = float64(n)
	}
	if m := isoDate.FindStringSubmatch(q); m != nil {
		req.Inputs["start_date"] = m[1]
	} else if m := shortDate.FindStringSubmatch(q); m != nil {
		year := time.Now().UTC().Year()
		if m[3] != "" {
			year, _ = strconv.Atoi(m[3])
		}
		months := map[string]int{"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12}
		day, _ := strconv.Atoi(m[1])
		req.Inputs["start_date"] = fmt.Sprintf("%04d-%02d-%02d", year, months[m[2]], day)
	}
	if id == "ctx_wfa" {
		if m := abroadDays.FindStringSubmatch(q); m != nil {
			n, _ := strconv.Atoi(m[1])
			req.Inputs["abroad_days"] = float64(n)
		}
		for _, city := range []string{"Dubai", "London", "Singapore", "Paris", "Tokyo"} {
			if strings.Contains(q, strings.ToLower(city)) {
				req.Inputs["destination"] = city
			}
		}
	}
	if _, ok := req.Inputs["days"]; !ok {
		return "", req, errors.New("Specify leave duration, start date and, for work abroad, duration and destination; or edit the understood inputs")
	}
	return id, req, nil
}
func (s *Server) ask(w http.ResponseWriter, r *http.Request) {
	var a AskRequest
	if err := decode(w, r, &a); err != nil || len(a.Question) > 4096 {
		fail(w, 400, "invalid_request", "Send a question under 4096 characters", "")
		return
	}
	id, req, err := parseAsk(a, principal(r))
	if err != nil {
		fail(w, 422, "needs_clarification", err.Error(), "")
		return
	}
	s.execute(w, r, id, req, false, a.Question)
}
func (s *Server) secure(next http.Handler) http.Handler {
	return http.TimeoutHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'none'")
		ctx := otel.GetTextMapPropagator().Extract(r.Context(), propagation.HeaderCarrier(r.Header))
		next.ServeHTTP(w, r.WithContext(ctx))
	}), 3*time.Second, `{"code":"timeout","message":"Context timed out; try again","trace_id":""}`)
}
func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, code, message, trace string) {
	writeJSON(w, status, contracts.ApiError{Code: code, Message: message, TraceId: trace})
}
