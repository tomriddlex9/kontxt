package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"connectrpc.com/connect"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/testutil"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestPreviewAsAttenuatesRESTAndRPCWithoutChangingActor(t *testing.T) {
	server, key := fixtureService(t)
	claims := map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "owner-actor", "email": "owner@example.test", "employee_id": "E1301", "roles": []string{"asker"}, "domains": []string{"HR"}, "preview_as": "meera-subject", "preview": true, "exp": time.Now().Add(time.Minute).Unix()}
	token := testutil.Token(t, key, "local-access", claims)
	date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
	question := "Can Meera take 5 days leave from " + date + " then work from London for 8 days?"
	h := server.Routes()
	w := requestHTTP(h, "/v1/ask", token, AskRequest{Question: question, EmployeeID: "E1301"})
	if w.Code != 200 {
		t.Fatalf("preview failed: %d %s", w.Code, w.Body.String())
	}
	var pkg engine.Result
	if err := json.Unmarshal(w.Body.Bytes(), &pkg); err != nil {
		t.Fatal(err)
	}
	if pkg.Outcome.Value != "cant_decide" || pkg.CallerID != "owner-actor" || pkg.Preview == nil || pkg.Preview.SubjectID != "meera-subject" || pkg.Preview.EmployeeID != "E1301" || pkg.Preview.ActorID != "owner-actor" {
		t.Fatalf("preview lost actor or target rights: %+v", pkg)
	}
	if _, err := time.Parse(time.RFC3339Nano, pkg.CreatedAt); err != nil || pkg.Mode != "live" {
		t.Fatal("record chronology/mode missing")
	}
	wrong := "Can Priya take 5 days leave from " + date + " then work from Dubai for 10 days?"
	inputs := map[string]any{"days": 5.0, "start_date": date, "abroad_days": 10.0, "destination": "Dubai"}
	for _, body := range []AskRequest{{Question: wrong, EmployeeID: "E1301"}, {Question: wrong, EmployeeID: "E1301", Inputs: inputs}} {
		w = requestHTTP(h, "/v1/ask", token, body)
		if w.Code != http.StatusForbidden {
			t.Fatalf("preview silently answered a different named person: %d %s", w.Code, w.Body.String())
		}
	}
	for _, request := range []engine.Request{{EmployeeID: "E1042", Inputs: inputs}, {EmployeeID: "E1301", Inputs: inputs, Mode: "test"}} {
		w = requestHTTP(h, "/v1/contexts/ctx_wfa:run", token, request)
		if w.Code != 403 {
			t.Fatalf("preview regained actor owner rights: %d %s", w.Code, w.Body.String())
		}
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", connect.WithGRPC())
	rpcInputs, _ := structpb.NewStruct(inputs)
	run := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_wfa", Inputs: rpcInputs})
	run.Header().Set("Authorization", "Bearer "+token)
	response, err := client.RunContext(context.Background(), run)
	if err != nil {
		t.Fatal(err)
	}
	preview := response.Msg.GetPackage().AsMap()["preview"].(map[string]any)
	if preview["actor_id"] != "owner-actor" || preview["subject_id"] != "meera-subject" {
		t.Fatal("RPC changed preview audit identity")
	}
	ask := connect.NewRequest(&contextv1.AskRequest{Question: wrong})
	ask.Header().Set("Authorization", "Bearer "+token)
	if _, err = client.Ask(context.Background(), ask); connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("RPC preview answered another named person: %v", err)
	}
	claims["roles"] = []string{"context_owner"}
	w = requestHTTP(h, "/v1/ask", testutil.Token(t, key, "local-access", claims), AskRequest{Question: question})
	if w.Code != 401 {
		t.Fatal("nonattenuated preview token accepted")
	}
}

func TestAskerNamedPersonCannotBeSilentlyOverridden(t *testing.T) {
	h, key := fixtureServer(t)
	token := testutil.Token(t, key, "local-access", map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "priya", "employee_id": "E1042", "roles": []string{"asker"}, "domains": []string{"HR"}, "exp": time.Now().Add(time.Minute).Unix()})
	w := requestHTTP(h, "/v1/ask", token, AskRequest{Question: "Can Rahul take 5 days leave from 14 Dec then work from Dubai for 10 days?", EmployeeID: "E1042"})
	if w.Code != 403 {
		t.Fatalf("different named person silently resolved to self: %d %s", w.Code, w.Body.String())
	}
}
