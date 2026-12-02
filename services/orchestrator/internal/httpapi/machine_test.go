package httpapi

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"testing"
	"time"

	"connectrpc.com/connect"
	contracts "contextstudio/contracts"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/policy"
	"contextstudio/orchestrator/internal/principals"
	"contextstudio/orchestrator/internal/testutil"
	"google.golang.org/protobuf/types/known/structpb"
)

func machineService(t *testing.T) (*Server, ed25519.PrivateKey, contracts.MachinePrincipalGrant) {
	t.Helper()
	s, key := fixtureService(t)
	store, e := delivery.Open(t.TempDir(), make([]byte, 32), 1<<20)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	r, e := principals.Open(store)
	if e != nil {
		t.Fatal(e)
	}
	g := contracts.MachinePrincipalGrant{Id: "app_travel", Kind: "app", Active: true, Domains: []contracts.Domain{"HR"}, AllowedContexts: []string{"ctx_machine_wfa"}, EmployeeIds: []string{"E1042", "E1107"}, GrantVersion: 1, RateLimitPerSecond: 100}
	if e = r.Synchronize(context.Background(), func(context.Context) ([]contracts.MachinePrincipalGrant, error) {
		return []contracts.MachinePrincipalGrant{g}, nil
	}); e != nil {
		t.Fatal(e)
	}
	s.Principals = r
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_machine_wfa"
	m.Governance.Callers = append(m.Governance.Callers, g.Id)
	for src, fields := range map[string][]string{"hris": {"date_of_joining", "employment_type"}, "leave": {"pl_balance"}, "remote": {"days_used"}, "device": {"vpn_enrolled"}} {
		m.Governance.Access = append(m.Governance.Access, policy.Grant{DataProduct: src, Mode: "live", Fields: fields})
	}
	if e = s.E.Load(testutil.Sign(t, m, key)); e != nil {
		t.Fatal(e)
	}
	return s, key, g
}

func machineToken(t *testing.T, key ed25519.PrivateKey, g contracts.MachinePrincipalGrant) string {
	return testutil.Token(t, key, "local-access", map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": g.Id, "caller_kind": g.Kind, "roles": []string{}, "domains": g.Domains, "allowed_contexts": g.AllowedContexts, "employee_ids": g.EmployeeIds, "grant_version": g.GrantVersion, "exp": time.Now().Add(5 * time.Minute).Unix()})
}

func machineInputs() map[string]any {
	return map[string]any{"days": 5., "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02"), "abroad_days": 10., "destination": "Dubai"}
}

func TestMachineRESTAndRPCScopesAndRotation(t *testing.T) {
	s, key, g := machineService(t)
	token := machineToken(t, key, g)
	h := s.Routes()
	req := engine.Request{EmployeeID: "E1042", Inputs: machineInputs()}
	w := requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, req)
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	var pkg engine.Result
	if e := json.Unmarshal(w.Body.Bytes(), &pkg); e != nil || pkg.PrincipalGrantVersion != 1 || pkg.CallerKind != "app" || pkg.CallerID != g.Id || pkg.Outcome.Value != "yes_with_conditions" {
		t.Fatalf("bad machine package %s %v", w.Body.String(), e)
	}
	for _, c := range []struct{ id, employee, mode string }{{"ctx_wfa", "E1042", "live"}, {"ctx_machine_wfa", "E1301", "live"}, {"ctx_machine_wfa", "E1042", "test"}} {
		bad := req
		bad.EmployeeID = c.employee
		bad.Mode = c.mode
		w = requestHTTP(h, "/v1/contexts/"+c.id+":run", token, bad)
		if w.Code != 403 && w.Code != 404 {
			t.Fatalf("scope bypass %d %s", w.Code, w.Body.String())
		}
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", connect.WithGRPC())
	inputs, _ := structpb.NewStruct(machineInputs())
	rpc := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_machine_wfa", EmployeeId: "E1042", Inputs: inputs})
	rpc.Header().Set("Authorization", "Bearer "+token)
	if _, e := client.RunContext(context.Background(), rpc); e != nil {
		t.Fatal(e)
	}
	g.GrantVersion = 2
	if e := s.Principals.Upsert(g); e != nil {
		t.Fatal(e)
	}
	w = requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, req)
	if w.Code != 403 {
		t.Fatalf("old token %d", w.Code)
	}
	if _, e := client.RunContext(context.Background(), rpc); connect.CodeOf(e) != connect.CodePermissionDenied {
		t.Fatal(e)
	}
	token = machineToken(t, key, g)
	w = requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, req)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	g.Active = false
	g.GrantVersion = 3
	if e := s.Principals.Upsert(g); e != nil {
		t.Fatal(e)
	}
	if w = requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, req); w.Code != 403 {
		t.Fatal("disabled client accepted")
	}
}

func TestMachineMCPExplicitEmployeeTransport(t *testing.T) {
	s, key, g := machineService(t)
	token := machineToken(t, key, g)
	h := s.Routes()
	w := requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var listing struct {
		Result struct {
			Tools []struct {
				Name        string            `json:"name"`
				Meta        map[string]string `json:"_meta"`
				InputSchema map[string]any    `json:"inputSchema"`
			}
		}
	}
	if e := json.Unmarshal(w.Body.Bytes(), &listing); e != nil {
		t.Fatal(e)
	}
	name := ""
	for _, tool := range listing.Result.Tools {
		if tool.Meta["context_id"] == "ctx_machine_wfa" {
			name = tool.Name
			if _, ok := tool.InputSchema["properties"].(map[string]any)["employee_id"]; ok {
				t.Fatal("transport selector weakened business schema")
			}
			if tool.Meta["helio/employee_selection"] == "" {
				t.Fatal("transport metadata selection not documented")
			}
		}
	}
	if name == "" {
		t.Fatal("scoped tool missing", w.Body.String())
	}
	inputs := machineInputs()
	inputs["employee_id"] = "E1042"
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": name, "arguments": inputs}})
	var out struct {
		Result struct {
			IsError bool `json:"isError"`
			Content []struct {
				Text string `json:"text"`
			}
		}
	}
	if e := json.Unmarshal(w.Body.Bytes(), &out); e != nil || out.Result.IsError || len(out.Result.Content) != 1 {
		t.Fatal(w.Body.String(), e)
	}
	var pkg engine.Result
	if e := json.Unmarshal([]byte(out.Result.Content[0].Text), &pkg); e != nil || pkg.Outcome.Value != "yes_with_conditions" {
		t.Fatal(w.Body.String(), e)
	}
	if _, exists := pkg.Inputs["employee_id"]; exists {
		t.Fatal("transport employee leaked into business inputs")
	}
	inputs["employee_id"] = "E1301"
	w = requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": map[string]any{"name": name, "arguments": inputs}})
	if !json.Valid(w.Body.Bytes()) {
		t.Fatal(w.Body.String())
	}
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	if !out.Result.IsError {
		t.Fatal("MCP unauthorized employee accepted")
	}
}

func TestMachineRequiresNamedCallerAndExplicitFieldGrants(t *testing.T) {
	s, key, g := machineService(t)
	for _, c := range []struct {
		id     string
		named  bool
		fields bool
	}{{"ctx_no_named", false, true}, {"ctx_no_fields", true, false}, {"ctx_missing_field", true, true}} {
		m := testutil.Source(t, "ctx_wfa")
		m.ContextID = c.id
		if c.named {
			m.Governance.Callers = append(m.Governance.Callers, g.Id)
		}
		if c.fields {
			m.Governance.Access = []policy.Grant{{DataProduct: "device", Mode: "live", Fields: []string{"vpn_enrolled"}}}
		}
		if e := s.E.Load(testutil.Sign(t, m, key)); e != nil {
			t.Fatal(e)
		}
		g.AllowedContexts = append(g.AllowedContexts, c.id)
	}
	g.GrantVersion++
	if e := s.Principals.Upsert(g); e != nil {
		t.Fatal(e)
	}
	token := machineToken(t, key, g)
	for _, id := range g.AllowedContexts[1:] {
		w := requestHTTP(s.Routes(), "/v1/contexts/"+id+":run", token, engine.Request{EmployeeID: "E1042", Inputs: machineInputs()})
		if w.Code != 403 && w.Code != 404 {
			t.Fatalf("missing grant accepted %s: %d %s", id, w.Code, w.Body.String())
		}
	}
}

func TestPrincipalInternalEndpointAndStartupFailClosed(t *testing.T) {
	s, key, g := machineService(t)
	h := s.Routes()
	if w := requestHTTP(h, "/v1/principals", "", g); w.Code != 401 {
		t.Fatal("untrusted registry mutation", w.Code)
	}
	g.GrantVersion = 2
	w := requestHTTP(h, "/v1/principals", s.InternalToken, g)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	g.Active = false
	w = requestHTTP(h, "/v1/principals", s.InternalToken, g)
	if w.Code != 409 {
		t.Fatal("same version mutation accepted", w.Code)
	}
	g.GrantVersion = 3
	g.Domains = []contracts.Domain{"Sales"}
	w = requestHTTP(h, "/v1/principals", s.InternalToken, g)
	if w.Code != 422 {
		t.Fatal("invalid domain", w.Code)
	}
	s.Principals = nil
	g.Domains = []contracts.Domain{"HR"}
	token := machineToken(t, key, g)
	w = requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, engine.Request{EmployeeID: "E1042", Inputs: machineInputs()})
	if w.Code != 503 {
		t.Fatal("unsynchronized machine accepted", w.Code)
	}
	if w = requestHTTP(h, "/v1/contexts/ctx_wfa:run", accessToken(t, key), engine.Request{EmployeeID: "E1042", Inputs: machineInputs()}); w.Code != 200 {
		t.Fatal("machine sync blocked human", w.Code)
	}
}

func TestMachineHTTPAndRPCRateLimit(t *testing.T) {
	s, key, g := machineService(t)
	g.GrantVersion++
	g.RateLimitPerSecond = 1
	if e := s.Principals.Upsert(g); e != nil {
		t.Fatal(e)
	}
	token := machineToken(t, key, g)
	h := s.Routes()
	req := engine.Request{EmployeeID: "E1042", Inputs: machineInputs()}
	if w := requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, req); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := requestHTTP(h, "/v1/contexts/ctx_machine_wfa:run", token, req); w.Code != 429 || w.Header().Get("Retry-After") != "1" {
		t.Fatal("unbounded HTTP machine rate", w.Code)
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", connect.WithGRPC())
	inputs, _ := structpb.NewStruct(machineInputs())
	rpc := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_machine_wfa", EmployeeId: "E1042", Inputs: inputs})
	rpc.Header().Set("Authorization", "Bearer "+token)
	if _, e := client.RunContext(context.Background(), rpc); connect.CodeOf(e) != connect.CodeResourceExhausted {
		t.Fatal("unbounded RPC machine rate", e)
	}
}

func TestSensitiveOutputRejectionHasStablePublicCode(t *testing.T) {
	s, key := fixtureService(t)
	store, e := delivery.Open(t.TempDir(), make([]byte, 32), 1<<20)
	if e != nil {
		t.Fatal(e)
	}
	defer func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	}()
	s.Manifests = store
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_sensitive_output"
	m.Intent.OutcomeType = "value"
	m.Intent.OutputExpr = "request.days"
	for i := range m.Bindings {
		if m.Bindings[i].Var == "request.days" {
			m.Bindings[i].PII = true
		}
	}
	w := requestHTTP(s.Routes(), "/v1/manifests", s.InternalToken, testutil.Sign(t, m, key))
	var failure map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &failure)
	if w.Code != 422 || failure["code"] != "sensitive_output_restricted" || failure["message"] != engine.SensitiveOutputMessage {
		t.Fatal(w.Code, w.Body.String())
	}
}
