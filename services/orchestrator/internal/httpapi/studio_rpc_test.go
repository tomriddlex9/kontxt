package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"

	"connectrpc.com/connect"
	contracts "contextstudio/contracts"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/identity"
	"google.golang.org/protobuf/types/known/structpb"
)

func TestStudioRPCFacadeForwardsSessionAndCanonicalDocuments(t *testing.T) {
	for _, protocol := range []struct {
		name    string
		options []connect.ClientOption
	}{{"connect-json", []connect.ClientOption{connect.WithProtoJSON()}}, {"grpc", []connect.ClientOption{connect.WithGRPC()}}} {
		t.Run(protocol.name, func(t *testing.T) {
			server, key := fixtureService(t)
			seedRaw, err := os.ReadFile("../../../../db/seed/demo.json")
			if err != nil {
				t.Fatal(err)
			}
			var seed struct {
				Contexts []map[string]any `json:"contexts"`
			}
			if err = json.Unmarshal(seedRaw, &seed); err != nil || len(seed.Contexts) == 0 {
				t.Fatal("missing canonical Context fixture")
			}
			detail := seed.Contexts[0]
			detail["assembly"] = map[string]any{"revision": 7}
			detail["versions"] = []map[string]string{{"version": "1.4.0", "state": "draft"}}
			id := detail["id"].(string)
			pkg, err := server.E.Run(context.Background(), "ctx_wfa", engine.Request{EmployeeID: "E1042", Mode: "test", Today: "2026-12-02", Inputs: map[string]any{"days": 5.0, "start_date": "2026-12-14", "abroad_days": 10.0, "destination": "Dubai"}}, identity.Principal{Subject: "owner", EmployeeID: "E1042", Roles: []string{"context_owner"}, Domains: []string{"HR"}})
			if err != nil {
				t.Fatal(err)
			}
			patchSeen := false
			server.StudioURL = "http://studio.internal"
			server.StudioClient = &http.Client{Transport: roundTrip(func(request *http.Request) (*http.Response, error) {
				status := 200
				var body any
				if request.Header.Get("Authorization") != "Bearer opaque-studio-session" {
					status = 401
					body = map[string]string{"code": "unauthenticated", "message": "Sign in again"}
				} else {
					switch {
					case request.URL.Path == "/v1/contexts":
						if request.URL.Query().Get("q") != "leave abroad" {
							t.Error("search filter changed in bridge")
						}
						body = []map[string]any{seed.Contexts[0]}
						copy := map[string]any{}
						for k, v := range detail {
							if k != "assembly" && k != "versions" {
								copy[k] = v
							}
						}
						body = []map[string]any{copy}
					case request.Method == http.MethodPatch:
						var update struct {
							Patch    map[string]any `json:"patch"`
							Revision int64          `json:"revision"`
						}
						_ = json.NewDecoder(request.Body).Decode(&update)
						if update.Revision != 7 {
							status = 409
							body = map[string]string{"code": "stale_revision", "message": "Refresh before saving", "trace_id": "trace_upstream"}
						} else {
							patchSeen = update.Patch["name"] == "Updated"
							body = detail
						}
					case strings.HasSuffix(request.URL.Path, "/readiness"):
						if !strings.Contains(request.URL.Path, "/versions/1.4.0/") {
							t.Error("readiness did not resolve current version")
						}
						body = map[string]any{"ready": false, "blockers": []any{}}
					case strings.HasPrefix(request.URL.Path, "/v1/runs/"):
						body = pkg
					case request.URL.Path == "/v1/contexts/"+id:
						body = detail
						body.(map[string]any)["version"] = "1.4.0"
					default:
						status = 404
						body = map[string]string{"code": "not_found", "message": "Missing"}
					}
				}
				raw, _ := json.Marshal(body)
				return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(raw)), Header: make(http.Header)}, nil
			})}
			client := contextstudiov1connect.NewStudioServiceClient(rpcHTTPClient(t, server.Routes()), "http://context-runtime.test", protocol.options...)
			auth := func(header http.Header) { header.Set("Authorization", "Bearer opaque-studio-session") }
			list := connect.NewRequest(&contextv1.ListContextsRequest{State: "live", Domain: "HR", Q: "leave abroad"})
			auth(list.Header())
			listed, err := client.ListContexts(context.Background(), list)
			if err != nil || len(listed.Msg.GetContexts()) != 1 {
				t.Fatalf("list proxy failed: %v", err)
			}
			get := connect.NewRequest(&contextv1.GetContextRequest{ContextId: id, Version: "1.4.0"})
			auth(get.Header())
			got, err := client.GetContext(context.Background(), get)
			if err != nil || got.Msg.GetContext().AsMap()["id"] != id {
				t.Fatalf("detail proxy failed: %v", err)
			}
			patch, _ := structpb.NewStruct(map[string]any{"name": "Updated"})
			update := connect.NewRequest(&contextv1.UpdateAssemblyRequest{ContextId: id, Version: "1.4.0", Step: "describe", Patch: patch, Revision: 7})
			auth(update.Header())
			if _, err = client.UpdateAssembly(context.Background(), update); err != nil || !patchSeen {
				t.Fatalf("Assembly proxy changed request: %v", err)
			}
			ready := connect.NewRequest(&contextv1.GetContextRequest{ContextId: id})
			auth(ready.Header())
			if _, err = client.GetReadiness(context.Background(), ready); err != nil {
				t.Fatalf("readiness proxy failed: %v", err)
			}
			run := connect.NewRequest(&contextv1.GetRunRequest{RunId: "run_bridge"})
			auth(run.Header())
			history, err := client.GetRun(context.Background(), run)
			if err != nil || history.Msg.GetPackage().AsMap()["run_id"] != pkg.RunID {
				t.Fatalf("history proxy failed: %v", err)
			}
			update.Msg.Revision = 6
			if _, err = client.UpdateAssembly(context.Background(), update); connect.CodeOf(err) != connect.CodeAborted {
				t.Fatalf("stale revision code changed: %v", err)
			}
			get.Header().Set("Authorization", "Bearer "+accessToken(t, key))
			if _, err = client.GetContext(context.Background(), get); connect.CodeOf(err) != connect.CodeUnauthenticated {
				t.Fatalf("Runtime JWT bypassed Studio session: %v", err)
			}
		})
	}
}
func TestStudioBridgeFailsClosedOnUnknownContractFields(t *testing.T) {
	if _, err := canonicalDocument([]byte(`{"ready":true,"blockers":[],"invented":true}`), &contracts.Readiness{}); connect.CodeOf(err) != connect.CodeInternal {
		t.Fatal("unknown upstream fields escaped generated contract")
	}
}
