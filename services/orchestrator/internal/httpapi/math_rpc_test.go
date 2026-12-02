//go:build !nocel

package httpapi

import (
	"context"
	"strings"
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

func TestRPCValueExecutesAuthoredMinMaxWithoutRewritingSource(t *testing.T) {
	server, key := fixtureService(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_rpc_min_value"
	m.Intent.OutcomeType = "value"
	m.Intent.OutputExpr = "min(leave.pl_balance, 60)"
	m.Intent.OutputUnit = "days"
	m.Conditions = []manifest.Condition{}
	if err := server.E.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, server.Routes()), "http://runtime.test", connect.WithGRPC())
	inputs, _ := structpb.NewStruct(map[string]any{"days": 5., "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")})
	request := connect.NewRequest(&contextv1.RunContextRequest{ContextId: m.ContextID, EmployeeId: "E1042", Inputs: inputs})
	request.Header().Set("Authorization", "Bearer "+accessToken(t, key))
	response, err := client.RunContext(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	outcome := response.Msg.GetPackage().AsMap()["outcome"].(map[string]any)
	if outcome["type"] != "value" || outcome["status"] != "answered" || outcome["value"] != 18. || outcome["unit"] != "days" {
		t.Fatal("authored numeric source expression did not execute", outcome)
	}
}

func TestUnrepresentableIntegerValueFailsWithoutRoundedAnswerOrValueLeak(t *testing.T) {
	server, key := fixtureService(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_precision_guard"
	m.Intent.OutcomeType = "value"
	m.Intent.OutputExpr = "max(9007199254740992,9007199254740993)"
	m.Conditions = []manifest.Condition{}
	if err := server.E.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	inputs := map[string]any{"days": 5., "start_date": time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")}
	token := accessToken(t, key)
	w := requestHTTP(server.Routes(), "/v1/contexts/"+m.ContextID+":run", token, engine.Request{EmployeeID: "E1042", Inputs: inputs})
	if w.Code != 422 || !strings.Contains(w.Body.String(), "numeric_precision_unsupported") || strings.Contains(w.Body.String(), "900719925474099") {
		t.Fatal("integer answer rounded or leaked", w.Code, w.Body.String())
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, server.Routes()), "http://runtime.test", connect.WithGRPC())
	structured, _ := structpb.NewStruct(inputs)
	req := connect.NewRequest(&contextv1.RunContextRequest{ContextId: m.ContextID, EmployeeId: "E1042", Inputs: structured})
	req.Header().Set("Authorization", "Bearer "+token)
	if _, err := client.RunContext(context.Background(), req); connect.CodeOf(err) != connect.CodeInvalidArgument || !strings.Contains(err.Error(), "represented exactly") || strings.Contains(err.Error(), "900719925474099") {
		t.Fatal("RPC returned rounded value or unsafe error", err)
	}
}
