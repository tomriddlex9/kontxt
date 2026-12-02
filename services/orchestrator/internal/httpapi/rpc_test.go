package httpapi

import (
	"context"
	"errors"
	"net"
	"net/http"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
	"google.golang.org/protobuf/types/known/structpb"
)

// Real standard-library HTTP/2 framing over net.Pipe exercises RPC protocols
// without requiring a listening socket or a deprecated HTTP/2 implementation.
type pipeListener struct {
	connections chan net.Conn
	done        chan struct{}
	once        sync.Once
}

func (l *pipeListener) Accept() (net.Conn, error) {
	select {
	case conn := <-l.connections:
		return conn, nil
	case <-l.done:
		return nil, net.ErrClosed
	}
}
func (l *pipeListener) Close() error   { l.once.Do(func() { close(l.done) }); return nil }
func (l *pipeListener) Addr() net.Addr { return pipeAddress("runtime.test") }

type pipeAddress string

func (a pipeAddress) Network() string { return "pipe" }
func (a pipeAddress) String() string  { return string(a) }
func rpcHTTPClient(t *testing.T, h http.Handler) *http.Client {
	t.Helper()
	listener := &pipeListener{connections: make(chan net.Conn), done: make(chan struct{})}
	serverProtocols := new(http.Protocols)
	serverProtocols.SetHTTP1(true)
	serverProtocols.SetUnencryptedHTTP2(true)
	server := &http.Server{Handler: h, Protocols: serverProtocols, ReadHeaderTimeout: time.Second}
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) && !errors.Is(err, net.ErrClosed) {
			t.Error(err)
		}
	}()
	clientProtocols := new(http.Protocols)
	clientProtocols.SetUnencryptedHTTP2(true)
	transport := &http.Transport{Protocols: clientProtocols, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		client, connection := net.Pipe()
		select {
		case listener.connections <- connection:
			return client, nil
		case <-ctx.Done():
			_ = client.Close()
			_ = connection.Close()
			return nil, ctx.Err()
		case <-listener.done:
			_ = client.Close()
			_ = connection.Close()
			return nil, net.ErrClosed
		}
	}}
	t.Cleanup(func() {
		transport.CloseIdleConnections()
		if err := server.Close(); err != nil {
			t.Error(err)
		}
	})
	return &http.Client{Transport: transport, Timeout: 3 * time.Second}
}

func TestRuntimeRPCProtocolsSharePackagesAndPermissions(t *testing.T) {
	for _, protocol := range []struct {
		name    string
		options []connect.ClientOption
	}{{"connect-protobuf", nil}, {"connect-json", []connect.ClientOption{connect.WithProtoJSON()}}, {"grpc", []connect.ClientOption{connect.WithGRPC()}}, {"grpc-web", []connect.ClientOption{connect.WithGRPCWeb()}}} {
		t.Run(protocol.name, func(t *testing.T) {
			server, key := fixtureService(t)
			client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, server.Routes()), "http://context-runtime.test", protocol.options...)
			date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
			inputs, err := structpb.NewStruct(map[string]any{"days": 5.0, "start_date": date, "abroad_days": 10.0, "destination": "Dubai"})
			if err != nil {
				t.Fatal(err)
			}
			request := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_wfa", EmployeeId: "E1042", Inputs: inputs, Mode: "test", Version: "1.3.0"})
			request.Header().Set("Authorization", "Bearer "+accessToken(t, key))
			response, err := client.RunContext(context.Background(), request)
			if err != nil {
				t.Fatal(err)
			}
			pkg := response.Msg.GetPackage().AsMap()
			if pkg["outcome"].(map[string]any)["value"] != "yes_with_conditions" || pkg["context"].(map[string]any)["id"] != "ctx_wfa" || response.Header().Get("X-Trace-Id") == "" {
				t.Fatalf("RPC lost outcome or trace: %#v", pkg)
			}
			response, err = client.ResolveContext(context.Background(), request)
			if err != nil {
				t.Fatal(err)
			}
			if _, exists := response.Msg.GetPackage().AsMap()["wording"]; exists {
				t.Fatal("Resolve unexpectedly included human wording")
			}
			ask := connect.NewRequest(&contextv1.AskRequest{Question: "Can Meera take 5 days leave from " + date + " then work from London for 8 days?"})
			ask.Header().Set("Authorization", "Bearer "+accessToken(t, key))
			answer, err := client.Ask(context.Background(), ask)
			if err != nil {
				t.Fatal(err)
			}
			if answer.Msg.GetPackage().AsMap()["outcome"].(map[string]any)["value"] != "cant_decide" {
				t.Fatal("RPC reader guessed missing laptop")
			}
			anonymous := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_wfa", Inputs: inputs})
			if _, err = client.RunContext(context.Background(), anonymous); connect.CodeOf(err) != connect.CodeUnauthenticated {
				t.Fatalf("anonymous RPC accepted: %v", err)
			}
			asker := testutil.Token(t, key, "local-access", map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "asker", "employee_id": "E1042", "roles": []string{"asker"}, "domains": []string{"HR"}, "exp": time.Now().Add(time.Minute).Unix()})
			forbidden := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_wfa", EmployeeId: "E1107", Inputs: inputs})
			forbidden.Header().Set("Authorization", "Bearer "+asker)
			if _, err = client.RunContext(context.Background(), forbidden); connect.CodeOf(err) != connect.CodePermissionDenied {
				t.Fatalf("RPC bypassed employee permission: %v", err)
			}
			server.E.Retire("ctx_wfa")
			if _, err = client.RunContext(context.Background(), request); connect.CodeOf(err) != connect.CodeFailedPrecondition {
				t.Fatalf("RPC ran retired Context: %v", err)
			}
		})
	}
}

func TestRPCErrorsPreserveTransportMeaning(t *testing.T) {
	for _, c := range []struct {
		err  error
		code connect.Code
	}{{engine.ErrForbidden, connect.CodePermissionDenied}, {engine.ErrUnknownContext, connect.CodeNotFound}, {engine.ErrRetired, connect.CodeFailedPrecondition}, {ErrRunStorage, connect.CodeUnavailable}, {context.DeadlineExceeded, connect.CodeDeadlineExceeded}, {context.Canceled, connect.CodeCanceled}, {errors.New("invalid date"), connect.CodeInvalidArgument}} {
		if got := connect.CodeOf(rpcError(context.Background(), c.err)); got != c.code {
			t.Fatalf("%v mapped to %v want %v", c.err, got, c.code)
		}
	}
}

func TestRPCAskSelectedCloneReadsItsActualSchema(t *testing.T) {
	server, key := fixtureService(t)
	clone := testutil.Source(t, "ctx_wfa")
	clone.ContextID = "ctx_c9e1f2710a1f4f95"
	if err := server.E.Load(testutil.Sign(t, clone, key)); err != nil {
		t.Fatal(err)
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, server.Routes()), "http://runtime.test", connect.WithGRPC())
	date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
	request := connect.NewRequest(&contextv1.AskRequest{ContextId: clone.ContextID, Question: "Can Priya take 5 days leave from " + date + " then work from Dubai for 10 days?"})
	request.Header().Set("Authorization", "Bearer "+accessToken(t, key))
	response, err := client.Ask(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	pkg := response.Msg.GetPackage().AsMap()
	if pkg["context"].(map[string]any)["id"] != clone.ContextID || pkg["inputs"].(map[string]any)["abroad_days"] != float64(10) {
		t.Fatal("gRPC Ask failed selected clone input schema")
	}
}

func TestRPCPackageRetainsExplicitExceptionProvenance(t *testing.T) {
	server, key := fixtureService(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_rpc_exception"
	m.Conditions = []manifest.Condition{}
	m.Rules[2].CEL = "false"
	m.Rules = append(m.Rules, manifest.Rule{ID: "E_R7", SourceRuleID: "R7", KP: m.Rules[2].KP, KPVersion: m.Rules[2].KPVersion, Page: 17, Text: "Explicit reviewed notice waiver", Kind: "exception", CEL: "true", Effect: "allow", Overrides: []string{"R7"}})
	m.Execution.Order = append(m.Execution.Order, "E_R7")
	if err := server.E.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, server.Routes()), "http://runtime.test", connect.WithGRPC())
	inputs, _ := structpb.NewStruct(map[string]any{"days": 5.0, "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")})
	request := connect.NewRequest(&contextv1.RunContextRequest{ContextId: m.ContextID, Inputs: inputs, Mode: "test"})
	request.Header().Set("Authorization", "Bearer "+accessToken(t, key))
	response, err := client.RunContext(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	pkg := response.Msg.GetPackage().AsMap()
	if pkg["outcome"].(map[string]any)["value"] != "yes" {
		t.Fatal("approved exception not applied")
	}
	found := false
	for _, row := range pkg["rules"].([]any) {
		rule := row.(map[string]any)
		if rule["id"] == "R7" {
			if rule["status"] != "not_met" || rule["overridden_by"].([]any)[0] != "E_R7" {
				t.Fatal("original failure rewritten")
			}
		}
		if rule["id"] == "E_R7" {
			found = true
			if rule["status"] != "applied" || rule["effect"] != "allow" || rule["source_rule_id"] != "R7" {
				t.Fatal("exception provenance lost over RPC")
			}
		}
	}
	if !found {
		t.Fatal("exception row absent over RPC")
	}
}

func TestParentChildSamePolicyDifferentVersionsRetainExactSourceIdentity(t *testing.T) {
	server, key := fixtureService(t)
	child := testutil.Source(t, "ctx_pl_elig")
	child.ContextID = "ctx_provenance_child"
	child.Conditions = []manifest.Condition{}
	child.Rules = []manifest.Rule{{ID: "compiled_child", SourceRuleID: "R5", KP: "kp_shared", KPVersion: "2.0", Page: 2, Text: "Child policy rule", Kind: "rule", CEL: "true"}}
	child.Execution.Order = []string{"compiled_child"}
	if err := server.E.Load(testutil.Sign(t, child, key)); err != nil {
		t.Fatal(err)
	}
	parent := testutil.Source(t, "ctx_pl_elig")
	parent.ContextID = "ctx_provenance_parent"
	parent.Conditions = []manifest.Condition{}
	parent.Rules = []manifest.Rule{{ID: "compiled_parent", SourceRuleID: "R5", KP: "kp_shared", KPVersion: "1.0", Page: 1, Text: "Parent policy rule", Kind: "rule", CEL: "true"}}
	parent.Execution.Order = []string{"compiled_parent"}
	parent.Chains = []manifest.Chain{{When: "true", ContextID: child.ContextID, Version: child.Version}}
	if err := server.E.Load(testutil.Sign(t, parent, key)); err != nil {
		t.Fatal(err)
	}
	for _, options := range [][]connect.ClientOption{{connect.WithGRPC()}, {connect.WithProtoJSON()}} {
		client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, server.Routes()), "http://runtime.test", options...)
		inputs, _ := structpb.NewStruct(map[string]any{"days": 5., "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")})
		request := connect.NewRequest(&contextv1.RunContextRequest{ContextId: parent.ContextID, EmployeeId: "E1042", Inputs: inputs})
		request.Header().Set("Authorization", "Bearer "+accessToken(t, key))
		response, err := client.RunContext(context.Background(), request)
		if err != nil {
			t.Fatal(err)
		}
		pkg := response.Msg.GetPackage().AsMap()
		seen := map[string]string{}
		for _, item := range pkg["rules"].([]any) {
			row := item.(map[string]any)
			if row["kp"] != "kp_shared" || row["source_rule_id"] != "R5" {
				t.Fatal("raw policy identity/source rule mutated", row)
			}
			seen[row["id"].(string)] = row["kp_version"].(string)
		}
		if seen["compiled_parent"] != "1.0" || seen[child.ContextID+"::compiled_child"] != "2.0" {
			t.Fatal("parent/child version identity collided", seen)
		}
		citations := map[string]bool{}
		for _, item := range pkg["citations"].([]any) {
			row := item.(map[string]any)
			citations[row["kp"].(string)+"@"+row["version"].(string)] = true
		}
		if !citations["kp_shared@1.0"] || !citations["kp_shared@2.0"] {
			t.Fatal("exact policy citations collided", citations)
		}
	}
}
