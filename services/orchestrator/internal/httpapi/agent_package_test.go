package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/testutil"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestAgentProjectionExactByteBoundaryNeverDropsBusinessFields(t *testing.T) {
	s, key := fixtureService(t)
	p, _ := s.authenticate("Bearer " + accessToken(t, key))
	full, err := s.E.Run(context.Background(), "ctx_wfa", engine.Request{EmployeeID: "E1042", Inputs: machineInputs()}, p)
	if err != nil {
		t.Fatal(err)
	}
	full.Wording = "human wording"
	raw, _ := json.Marshal(full)
	originalSteps := len(full.Steps)
	compact, err := projectAgentPackage(full)
	if err != nil {
		t.Fatal(err)
	}
	if len(compact.Steps) != 0 || compact.Wording != "" || len(full.Steps) != originalSteps || full.Wording == "" {
		t.Fatal("projection modified saved full package")
	}
	compactRaw, _ := json.Marshal(compact)
	var expected, actual map[string]any
	_ = json.Unmarshal(raw, &expected)
	_ = json.Unmarshal(compactRaw, &actual)
	delete(expected, "wording")
	expected["steps"] = []any{}
	want, _ := json.Marshal(expected)
	got, _ := json.Marshal(actual)
	if string(want) != string(got) {
		t.Fatal("projection dropped a business/provenance field")
	}
	padding := AgentPackageMaxBytes - len(compactRaw)
	full.Context.Name += strings.Repeat("x", padding)
	boundary, err := projectAgentPackage(full)
	if err != nil {
		t.Fatal("exact limit rejected", err)
	}
	encoded, _ := json.Marshal(boundary)
	if len(encoded) != AgentPackageMaxBytes {
		t.Fatal("incorrect byte budget")
	}
	full.Context.Name += "x"
	if _, err = projectAgentPackage(full); err == nil {
		t.Fatal("overbudget package accepted")
	}
	full.Context.Name = strings.TrimSuffix(full.Context.Name, "x") + "é"
	if _, err = projectAgentPackage(full); err == nil {
		t.Fatal("UTF8 byte budget treated as rune count")
	}
}

func TestOversizedResolveRecordsCompletePackageBeforeTransportError(t *testing.T) {
	s, key := fixtureService(t)
	store, err := delivery.Open(t.TempDir(), make([]byte, 32), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	r := newRecorder("http://studio.test", s.InternalToken, s.Log, &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 503, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}, store)
	t.Cleanup(func() { r.Close(context.Background()) })
	s.Recorder = r
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_agent_budget"
	m.Rules[0].Text = strings.Repeat("approved policy text ", 400)
	if err = s.E.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	inputs := map[string]any{"days": 5., "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")}
	token := accessToken(t, key)
	h := s.Routes()
	w := requestHTTP(h, "/v1/contexts/"+m.ContextID+":resolve", token, engine.Request{EmployeeID: "E1042", Inputs: inputs})
	if w.Code != 413 || !strings.Contains(w.Body.String(), "agent_package_too_large") || !strings.Contains(w.Body.String(), "/contexts/"+m.ContextID+"/runs/run_") {
		t.Fatal("resolve silently truncated or lost recovery path", w.Code, w.Body.String())
	}
	ids, _ := store.IDs()
	if len(ids) != 1 {
		t.Fatal("full package not durably accepted before budget error")
	}
	saved, _ := store.Get(ids[0])
	var record Record
	if err = json.Unmarshal(saved, &record); err != nil || len(record.Package.Steps) != 9 || record.Package.Rules[0].Text != m.Rules[0].Text {
		t.Fatal("full stored package was truncated", err)
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", connect.WithGRPC())
	structured, _ := structpb.NewStruct(inputs)
	req := connect.NewRequest(&contextv1.RunContextRequest{ContextId: m.ContextID, EmployeeId: "E1042", Inputs: structured})
	req.Header().Set("Authorization", "Bearer "+token)
	if _, err = client.ResolveContext(context.Background(), req); connect.CodeOf(err) != connect.CodeResourceExhausted {
		t.Fatal("RPC budget differs", err)
	}
	p, _ := s.authenticate("Bearer " + token)
	name := contextToolNames(s.E.Contexts(p))[m.ContextID]
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": name, "arguments": inputs}})
	if !strings.Contains(w.Body.String(), "agent_package_too_large") || !strings.Contains(w.Body.String(), `"isError":true`) {
		t.Fatal("MCP budget differs", w.Body.String())
	}
	s.Recorder = nil
	_, err = s.runPackage(context.Background(), p, m.ContextID, engine.Request{EmployeeID: "E1042", Inputs: inputs}, true, "")
	if !errors.Is(err, ErrRunStorage) {
		t.Fatal("agent projection without durable full evidence accepted", err)
	}
}
