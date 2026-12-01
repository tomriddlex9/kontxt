package httpapi

import (
	"bytes"
	"context"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/rules"
	"contextstudio/orchestrator/internal/testutil"
	"crypto/ed25519"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func fixtureServer(t *testing.T) (http.Handler, ed25519.PrivateKey) {
	t.Helper()
	pub, key := testutil.Key(t)
	sources, err := gateway.LoadDir("../../testdata")
	if err != nil {
		t.Fatal(err)
	}
	c, err := rules.NewCompiler()
	if err != nil {
		t.Fatal(err)
	}
	e := engine.New(gateway.New(time.Second, time.Minute, sources...), c, pub)
	for _, id := range []string{"ctx_wfa", "ctx_pl_elig"} {
		if err = e.Load(testutil.Sign(t, testutil.Source(t, id), key)); err != nil {
			t.Fatal(err)
		}
	}
	return (&Server{E: e, Log: slog.New(slog.NewJSONHandler(io.Discard, nil)), AccessKey: pub, InternalToken: strings.Repeat("x", 32)}).Routes(), key
}
func accessToken(t *testing.T, key ed25519.PrivateKey) string {
	return testutil.Token(t, key, "local-access", map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "owner", "email": "owner@example.test", "employee_id": "E1042", "roles": []string{"context_owner"}, "domains": []string{"HR"}, "exp": time.Now().Add(time.Hour).Unix()})
}
func requestHTTP(h http.Handler, path, token string, body any) *httptest.ResponseRecorder {
	raw, _ := json.Marshal(body)
	r := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(raw))
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}
func TestRuntimeHTTPPackages(t *testing.T) {
	h, key := fixtureServer(t)
	token := accessToken(t, key)
	for emp, want := range map[string]string{"E1042": "yes_with_conditions", "E1107": "no", "E1219": "no", "E1301": "cant_decide"} {
		w := requestHTTP(h, "/v1/contexts/ctx_wfa:run", token, engine.Request{EmployeeID: emp, Mode: "test", Today: "2026-12-02", Inputs: map[string]any{"days": 5, "start_date": "2026-12-14", "abroad_days": 10, "destination": "Dubai"}})
		if w.Code != 200 {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		var result engine.Result
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if result.Outcome.Value != want {
			t.Fatalf("%s got %s", emp, result.Outcome.Value)
		}
	}
	if w := requestHTTP(h, "/v1/contexts/ctx_wfa:run", "", map[string]any{}); w.Code != 401 {
		t.Fatal("anonymous call accepted")
	}
}
func TestAskParsing(t *testing.T) {
	h, key := fixtureServer(t)
	w := requestHTTP(h, "/v1/ask", accessToken(t, key), AskRequest{Question: "Can Priya take 5 days leave from 14 Dec 2026 and then work from Dubai for 10 days?"})
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	var pkg engine.Result
	_ = json.Unmarshal(w.Body.Bytes(), &pkg)
	if pkg.Context.ID != "ctx_wfa" || pkg.Inputs["days"] != float64(5) || pkg.Inputs["destination"] != "Dubai" {
		t.Fatalf("question not parsed: %+v", pkg.Inputs)
	}
}
func TestAllDemonstratedDestinationsRouteWFA(t *testing.T) {
	h, key := fixtureServer(t)
	for _, q := range []string{"Can Meera take 5 days leave from 14 Dec then work from London for 8 days?", "Can Priya take 5 days leave from 14 Dec and then work from Dubai for 10 days?", "Can Rahul take 5 days leave from 14 Dec then work from Paris for 10 days?", "Can Arjun take 5 days leave from 14 Dec then work from Singapore for 8 days?"} {
		w := requestHTTP(h, "/v1/ask", accessToken(t, key), AskRequest{Question: q})
		if w.Code != 200 {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		var result engine.Result
		_ = json.Unmarshal(w.Body.Bytes(), &result)
		if result.Context.ID != "ctx_wfa" {
			t.Fatalf("work abroad routed to %s: %s", result.Context.ID, q)
		}
		if strings.Contains(q, "Meera") && result.Outcome.Value != "cant_decide" {
			t.Fatalf("missing laptop incorrectly answered: %+v", result.Outcome)
		}
	}
}
func TestMCPDiscoveryAndCall(t *testing.T) {
	h, key := fixtureServer(t)
	token := accessToken(t, key)
	w := requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
	if w.Code != 200 || !strings.Contains(w.Body.String(), "work_from_abroad_after_leave") {
		t.Fatal(w.Body.String())
	}
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": "work_from_abroad_after_leave", "arguments": map[string]any{"days": 5, "start_date": "2026-12-14", "abroad_days": 10, "destination": "Dubai"}}})
	if !strings.Contains(w.Body.String(), "yes_with_conditions") {
		t.Fatal(w.Body.String())
	}
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": map[string]any{"name": "not_allowed", "arguments": map[string]any{}}})
	if !strings.Contains(w.Body.String(), "unauthorized") {
		t.Fatal(w.Body.String())
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestRecorderDelivery(t *testing.T) {
	received := make(chan Record, 1)
	client := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "Bearer secret" {
			t.Error("missing service auth")
		}
		var v Record
		_ = json.NewDecoder(r.Body).Decode(&v)
		received <- v
		return &http.Response{StatusCode: 201, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}
	recorder := newRecorder("http://studio.test", "secret", slog.New(slog.NewJSONHandler(io.Discard, nil)), client)
	recorder.Submit(Record{Package: &engine.Result{RunID: "run_test", TraceID: "trace_test"}, CallerID: "owner", Mode: "test"})
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	recorder.Close(ctx)
	select {
	case got := <-received:
		if got.Package.RunID != "run_test" {
			t.Fatal("lost run identity")
		}
	default:
		t.Fatal("record not delivered")
	}
}
