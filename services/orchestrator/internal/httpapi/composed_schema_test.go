package httpapi

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"connectrpc.com/connect"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/policy"
	"contextstudio/orchestrator/internal/testutil"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestRootRefsAndAllOfChildProjectionAcrossTransportsAndMCPMetadata(t *testing.T) {
	s, key, g := machineService(t)
	authorize := func(m *manifest.Manifest) {
		m.Governance.Callers = append(m.Governance.Callers, g.Id)
		m.Governance.Access = []policy.Grant{{DataProduct: "hris", Mode: "live", Fields: []string{"date_of_joining", "employment_type"}}, {DataProduct: "leave", Mode: "live", Fields: []string{"pl_balance"}}}
	}
	child := testutil.Source(t, "ctx_pl_elig")
	child.ContextID = "ctx_ref_child"
	authorize(&child)
	child.Intent.InputSchema = map[string]any{"$defs": map[string]any{"inputs": map[string]any{"allOf": []any{map[string]any{"type": "object", "properties": map[string]any{"days": map[string]any{"type": "integer", "minimum": 1}}}, map[string]any{"properties": map[string]any{"start_date": map[string]any{"type": "string", "format": "date"}}, "required": []any{"days", "start_date"}}}, "unevaluatedProperties": false}}, "$ref": "#/$defs/inputs"}
	if err := s.E.Load(testutil.Sign(t, child, key)); err != nil {
		t.Fatal(err)
	}
	parent := testutil.Source(t, "ctx_pl_elig")
	parent.ContextID = "ctx_ref_parent"
	authorize(&parent)
	properties := parent.Intent.InputSchema["properties"].(map[string]any)
	properties["employee_id"] = map[string]any{"const": "business-reference"}
	properties["parent_only"] = map[string]any{"type": "boolean"}
	parent.Intent.InputSchema = map[string]any{"$defs": map[string]any{"inputs": parent.Intent.InputSchema}, "$ref": "#/$defs/inputs"}
	parent.Chains = []manifest.Chain{{When: "true", ContextID: child.ContextID, Version: child.Version}}
	if err := s.E.Load(testutil.Sign(t, parent, key)); err != nil {
		t.Fatal(err)
	}
	g.AllowedContexts = append(g.AllowedContexts, parent.ContextID, child.ContextID)
	g.GrantVersion++
	if err := s.Principals.Upsert(g); err != nil {
		t.Fatal(err)
	}
	token := machineToken(t, key, g)
	h := s.Routes()
	inputs := map[string]any{"days": 5., "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02"), "employee_id": "business-reference", "parent_only": true}
	check := func(pkg map[string]any) {
		if pkg["outcome"].(map[string]any)["value"] != "yes_with_conditions" || len(pkg["rules"].([]any)) != len(parent.Rules)+len(child.Rules) {
			t.Fatal("root refs lost child inputs or rules")
		}
		if pkg["inputs"].(map[string]any)["employee_id"] != "business-reference" {
			t.Fatal("business employee_id was consumed as transport metadata")
		}
	}
	for _, path := range []string{"/v1/contexts/" + parent.ContextID + ":run", "/v1/ask"} {
		var body any = engine.Request{EmployeeID: "E1042", Inputs: inputs}
		if path == "/v1/ask" {
			body = AskRequest{ContextID: parent.ContextID, EmployeeID: "E1042", Question: "Can Priya take leave?", Inputs: inputs}
		}
		w := requestHTTP(h, path, token, body)
		if w.Code != 200 {
			t.Fatal(path, w.Code, w.Body.String())
		}
		var pkg map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &pkg)
		check(pkg)
	}
	for _, option := range []connect.ClientOption{connect.WithGRPC(), connect.WithProtoJSON()} {
		client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", option)
		structured, _ := structpb.NewStruct(inputs)
		req := connect.NewRequest(&contextv1.RunContextRequest{ContextId: parent.ContextID, EmployeeId: "E1042", Inputs: structured})
		req.Header().Set("Authorization", "Bearer "+token)
		response, err := client.RunContext(context.Background(), req)
		if err != nil {
			t.Fatal(err)
		}
		check(response.Msg.GetPackage().AsMap())
	}
	w := requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
	var listing struct {
		Result struct {
			Tools []struct {
				Name        string            `json:"name"`
				Meta        map[string]string `json:"_meta"`
				InputSchema map[string]any    `json:"inputSchema"`
			}
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &listing); err != nil {
		t.Fatal(err)
	}
	name := ""
	for _, tool := range listing.Result.Tools {
		if tool.Meta["context_id"] == parent.ContextID {
			name = tool.Name
			want, _ := json.Marshal(parent.Intent.InputSchema)
			actual, _ := json.Marshal(tool.InputSchema)
			if string(want) != string(actual) {
				t.Fatal("MCP altered authored root-ref business schema")
			}
		}
	}
	if name == "" {
		t.Fatal("composed schema tool missing")
	}
	for _, employee := range []string{"E1042", "E1301"} {
		w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": name, "arguments": inputs, "_meta": map[string]any{"helio/employee_id": employee}}})
		var response struct {
			Result struct {
				IsError bool `json:"isError"`
				Content []struct {
					Text string `json:"text"`
				}
			}
		}
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if response.Result.IsError != (employee == "E1301") {
			t.Fatal("MCP subject scope incorrect", w.Body.String())
		}
		if employee == "E1042" {
			var pkg map[string]any
			_ = json.Unmarshal([]byte(response.Result.Content[0].Text), &pkg)
			check(pkg)
		}
	}
	// Ambiguous selectors on a legacy form cannot override each other.
	legacy := machineInputs()
	legacy["employee_id"] = "E1107"
	p, _ := s.authenticate("Bearer " + token)
	legacyName := contextToolNames(s.E.Contexts(p))["ctx_machine_wfa"]
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": map[string]any{"name": legacyName, "arguments": legacy, "_meta": map[string]any{"helio/employee_id": "E1042"}}})
	var rejected struct {
		Result struct {
			IsError bool `json:"isError"`
		}
	}
	_ = json.Unmarshal(w.Body.Bytes(), &rejected)
	if !rejected.Result.IsError {
		t.Fatal("dual selector accepted")
	}
}
