package httpapi

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/rules"
	"contextstudio/orchestrator/internal/testutil"
)

func fixtureService(t *testing.T) (*Server, ed25519.PrivateKey) {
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
	server := &Server{E: e, Log: slog.New(slog.NewJSONHandler(io.Discard, nil)), AccessKey: pub, InternalToken: strings.Repeat("x", 32)}
	// Transport tests exercise the same durable acceptance boundary as the app.
	store, err := delivery.Open(t.TempDir(), make([]byte, 32), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	recorder := newRecorder("http://studio.test", server.InternalToken, server.Log, &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 201, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}, store)
	t.Cleanup(func() { recorder.Close(context.Background()) })
	server.Recorder = recorder
	return server, key
}

func fixtureServer(t *testing.T) (http.Handler, ed25519.PrivateKey) {
	server, key := fixtureService(t)
	return server.Routes(), key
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
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": "work_from_abroad_after_leave", "arguments": map[string]any{"days": 5, "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02"), "abroad_days": 10, "destination": "Dubai"}}})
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
	store, err := delivery.Open(t.TempDir(), bytes.Repeat([]byte{1}, 32), 8192)
	if err != nil {
		t.Fatal(err)
	}
	recorder := newRecorder("http://studio.test", "secret", slog.New(slog.NewJSONHandler(io.Discard, nil)), client, store)
	if err := recorder.Submit(Record{Package: &engine.Result{RunID: "run_test", TraceID: "trace_test"}, CallerID: "owner", Mode: "test"}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-received:
	case <-time.After(time.Second):
		t.Fatal("record not delivered")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	recorder.Close(ctx)
	if store.Stats().Pending != 0 {
		t.Fatal("delivered record was not acknowledged")
	}
}

func TestRecorderRetriesAfterRestartAndRequiresCreated(t *testing.T) {
	dir := t.TempDir()
	key := bytes.Repeat([]byte{3}, 32)
	store, err := delivery.Open(dir, key, 16384)
	if err != nil {
		t.Fatal(err)
	}
	attempted := make(chan struct{}, 1)
	client := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		select {
		case attempted <- struct{}{}:
		default:
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}
	recorder := newRecorder("http://studio.test", "secret", slog.New(slog.NewJSONHandler(io.Discard, nil)), client, store)
	if err = recorder.Submit(Record{Package: &engine.Result{RunID: "run_restart", TraceID: "trace_restart"}, CallerID: "owner", Mode: "test"}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-attempted:
	case <-time.After(time.Second):
		t.Fatal("no delivery attempt")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	recorder.Close(ctx)
	if store.Stats().Pending != 1 {
		t.Fatal("HTTP200 incorrectly deleted accepted record")
	}
	store, err = delivery.Open(dir, key, 16384)
	if err != nil {
		t.Fatal(err)
	}
	delivered := make(chan string, 1)
	client = &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		var record Record
		_ = json.NewDecoder(r.Body).Decode(&record)
		delivered <- record.Package.RunID
		return &http.Response{StatusCode: 201, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}
	restarted := newRecorder("http://studio.test", "secret", slog.New(slog.NewJSONHandler(io.Discard, nil)), client, store)
	select {
	case id := <-delivered:
		if id != "run_restart" {
			t.Fatal("wrong restored record")
		}
	case <-time.After(time.Second):
		t.Fatal("restart did not retry pending delivery")
	}
	restarted.Close(ctx)
	if store.Stats().Pending != 0 {
		t.Fatal("HTTP201 did not delete delivered record")
	}
}

func TestStorageBackpressureReturnsNoOutcome(t *testing.T) {
	pub, key := testutil.Key(t)
	store, err := delivery.Open(t.TempDir(), bytes.Repeat([]byte{1}, 32), 1024)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.Put("run_full", bytes.Repeat([]byte{'x'}, 900)); err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 503, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}
	recorder := newRecorder("http://studio.test", "secret", slog.New(slog.NewJSONHandler(io.Discard, nil)), client, store)
	defer recorder.Close(context.Background())
	server := &Server{Log: slog.New(slog.NewJSONHandler(io.Discard, nil)), AccessKey: pub, Recorder: recorder}
	w := requestHTTP(server.Routes(), "/v1/contexts/ctx_wfa:run", accessToken(t, key), engine.Request{Inputs: map[string]any{}})
	if w.Code != 503 || strings.Contains(w.Body.String(), "outcome") {
		t.Fatalf("accepted unrecordable outcome: %d %s", w.Code, w.Body.String())
	}
}

func TestMCPDuplicateNamesNeverChooseArbitraryContext(t *testing.T) {
	server, key := fixtureService(t)
	clone := testutil.Source(t, "ctx_wfa")
	clone.ContextID = "ctx_wfa_copy"
	if err := server.E.Load(testutil.Sign(t, clone, key)); err != nil {
		t.Fatal(err)
	}
	h := server.Routes()
	token := accessToken(t, key)
	w := requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
	var listing struct {
		Result struct {
			Tools []struct {
				Name string `json:"name"`
			}
		} `json:"result"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &listing); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, tool := range listing.Result.Tools {
		if seen[tool.Name] || len(tool.Name) > 64 {
			t.Fatal("MCP tool registry contains ambiguous or oversized names")
		}
		seen[tool.Name] = true
	}
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": "work_from_abroad_after_leave", "arguments": map[string]any{"days": 5, "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02"), "abroad_days": 10, "destination": "Dubai"}}})
	if !strings.Contains(w.Body.String(), "Unknown or unauthorized") {
		t.Fatal("duplicate human names picked an arbitrary Context")
	}
}

func TestSelectedCloneQuestionUsesPublishedInputSchema(t *testing.T) {
	server, key := fixtureService(t)
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_c9e1f2710a1f4f95"
	m = testutil.Sign(t, m, key)
	if err := server.E.Load(m); err != nil {
		t.Fatal(err)
	}
	h := server.Routes()
	token := accessToken(t, key)
	date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
	w := requestHTTP(h, "/v1/ask", token, AskRequest{ContextID: m.ContextID, Question: "Can Priya take 5 days leave from " + date + " then work from Dubai for 10 days?"})
	if w.Code != 200 {
		t.Fatalf("clone question did not use its schema: %d %s", w.Code, w.Body.String())
	}
	var result engine.Result
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Context.ID != m.ContextID || result.Inputs["abroad_days"] != float64(10) || result.Inputs["destination"] != "Dubai" || result.Outcome.Value != "yes_with_conditions" {
		t.Fatalf("clone lost required question fields: %+v", result)
	}
}

func TestAskTraceRecordsReaderAndStructuredInputsSkipIt(t *testing.T) {
	s, key := fixtureService(t)
	h := s.Routes()
	token := accessToken(t, key)
	date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
	for _, structured := range []bool{false, true} {
		a := AskRequest{ContextID: "ctx_wfa", Question: "Can Priya take 5 days leave from " + date + " then work from Dubai for 10 days?"}
		if structured {
			a.Inputs = map[string]any{"days": 5., "start_date": date, "abroad_days": 10., "destination": "Dubai"}
		}
		w := requestHTTP(h, "/v1/ask", token, a)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var r engine.Result
		if err := json.Unmarshal(w.Body.Bytes(), &r); err != nil {
			t.Fatal(err)
		}
		want := "ok"
		if structured {
			want = "skip"
		}
		if r.Steps[1].Status != want || r.Steps[1].Ms < 0 {
			t.Fatal("reader trace was misleading", r.Steps[1])
		}
		if !structured && r.Steps[1].Ms == 0 {
			t.Fatal("reader duration not measured")
		}
	}
}
