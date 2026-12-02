package httpapi

import (
	"context"
	"encoding/json"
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

func TestPublishedInputSchemaEnforcedAcrossAllRuntimeTransports(t *testing.T) {
	s, key := fixtureService(t)
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_schema_transports"
	m.Name = "Schema constrained WFA"
	properties := m.Intent.InputSchema["properties"].(map[string]any)
	properties["destination"].(map[string]any)["enum"] = []any{"Dubai"}
	properties["tags"] = map[string]any{"type": "array", "items": map[string]any{"type": "string", "pattern": "^[a-z]+$"}, "uniqueItems": true}
	if err := s.E.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	h := s.Routes()
	token := accessToken(t, key)
	date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
	makeInputs := func(valid bool) map[string]any {
		city := "London"
		if valid {
			city = "Dubai"
		}
		return map[string]any{"days": 5., "start_date": date, "abroad_days": 10., "destination": city, "tags": []any{"travel", "leave"}}
	}
	for _, valid := range []bool{true, false} {
		inputs := makeInputs(valid)
		want := 200
		if !valid {
			want = 400
		}
		w := requestHTTP(h, "/v1/contexts/"+m.ContextID+":run", token, engine.Request{EmployeeID: "E1042", Inputs: inputs})
		if w.Code != want {
			t.Fatalf("REST schema ignored valid=%v %d %s", valid, w.Code, w.Body.String())
		}
		w = requestHTTP(h, "/v1/ask", token, AskRequest{ContextID: m.ContextID, EmployeeID: "E1042", Question: "Can Priya take 5 days leave from " + date + " then work from Dubai for 10 days?", Inputs: inputs})
		if w.Code != want {
			t.Fatalf("Ask schema ignored valid=%v %d %s", valid, w.Code, w.Body.String())
		}
		if !valid && strings.Contains(w.Body.String(), "London") {
			t.Fatal("value-bearing schema error leaked")
		}
		for _, option := range []connect.ClientOption{connect.WithGRPC(), connect.WithProtoJSON()} {
			client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", option)
			structured, _ := structpb.NewStruct(inputs)
			request := connect.NewRequest(&contextv1.RunContextRequest{ContextId: m.ContextID, EmployeeId: "E1042", Inputs: structured})
			request.Header().Set("Authorization", "Bearer "+token)
			_, err := client.RunContext(context.Background(), request)
			if valid && err != nil {
				t.Fatal(err)
			}
			if !valid && connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatal("RPC schema ignored", err)
			}
		}
	}
	// Natural-language extraction is validated by the same compiled schema.
	w := requestHTTP(h, "/v1/ask", token, AskRequest{ContextID: m.ContextID, Question: "Can Priya take 5 days leave from " + date + " then work from London for 10 days?"})
	if w.Code != 400 {
		t.Fatal("reader bypassed enum", w.Code, w.Body.String())
	}
	p, err := s.authenticate("Bearer " + token)
	if err != nil {
		t.Fatal(err)
	}
	name := contextToolNames(s.E.Contexts(p))[m.ContextID]
	for _, valid := range []bool{true, false} {
		w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": name, "arguments": makeInputs(valid)}})
		var response struct {
			Result struct {
				IsError bool `json:"isError"`
			}
		}
		if err = json.Unmarshal(w.Body.Bytes(), &response); err != nil || w.Code != 200 || response.Result.IsError == valid {
			t.Fatal("MCP schema ignored", valid, w.Body.String(), err)
		}
	}
}

func TestInvalidInputSchemaNeverActivatesPublishedManifest(t *testing.T) {
	s, key := fixtureService(t)
	store, err := delivery.Open(t.TempDir(), make([]byte, 32), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	}()
	s.Manifests = store
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_invalid_schema"
	m.Intent.InputSchema = map[string]any{"type": "object", "properties": map[string]any{"private": map[string]any{"minimum": "secret schema value"}}}
	w := requestHTTP(s.Routes(), "/v1/manifests", s.InternalToken, testutil.Sign(t, m, key))
	if w.Code != 422 || strings.Contains(w.Body.String(), "secret schema value") {
		t.Fatal("bad schema accepted or disclosed", w.Code, w.Body.String())
	}
	if store.Stats().Pending != 0 {
		t.Fatal("invalid schema persisted")
	}
	w = requestHTTP(s.Routes(), "/v1/contexts/"+m.ContextID+":run", accessToken(t, key), engine.Request{EmployeeID: "E1042", Inputs: map[string]any{}})
	if w.Code != 404 {
		t.Fatal("invalid schema activated", w.Code)
	}
}
