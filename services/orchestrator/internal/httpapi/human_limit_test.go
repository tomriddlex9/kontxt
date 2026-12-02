package httpapi

import (
	"context"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"connectrpc.com/connect"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/testutil"
	"google.golang.org/protobuf/types/known/structpb"
)

func frozenHumanLimiter(t *testing.T, burst int) (*HumanLimiter, *time.Time) {
	t.Helper()
	limit, err := NewHumanLimiter(1, burst)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	limit.clock = func() time.Time { return now }
	return limit, &now
}

func TestHumanBucketRefillConcurrencyAndBoundedIdleReclamation(t *testing.T) {
	limit, now := frozenHumanLimiter(t, 7)
	var accepted atomic.Int32
	var workers sync.WaitGroup
	for range 200 {
		workers.Go(func() {
			if limit.allow("same verified identity") {
				accepted.Add(1)
			}
		})
	}
	workers.Wait()
	if accepted.Load() != 7 {
		t.Fatal("concurrent calls exceeded burst", accepted.Load())
	}
	*now = now.Add(500 * time.Millisecond)
	if limit.allow("same verified identity") {
		t.Fatal("fractional tokens became a whole request")
	}
	*now = now.Add(500 * time.Millisecond)
	if !limit.allow("same verified identity") || limit.allow("same verified identity") {
		t.Fatal("refill did not enforce the configured rate")
	}
	limit.maximum = 2
	if !limit.allow("second identity") || limit.allow("third identity") || limit.allow("same verified identity") || len(limit.subjects) != 2 {
		t.Fatal("identity churn reset quota or exceeded bounded state")
	}
	*now = now.Add(15 * time.Minute)
	if !limit.allow("third identity") || len(limit.subjects) != 1 {
		t.Fatal("idle identities did not release capacity")
	}
	for _, values := range [][2]int{{0, 1}, {1001, 1}, {1, 0}, {1, 2001}} {
		if _, err := NewHumanLimiter(values[0], values[1]); err == nil {
			t.Fatal("unbounded or disabled runtime quota accepted")
		}
	}
}

func TestHumanQuotaSharedByRESTGRPCAndMCPAndBoundToVerifiedActor(t *testing.T) {
	s, key := fixtureService(t)
	s.HumanLimit, _ = frozenHumanLimiter(t, 3)
	h := s.Routes()
	token := accessToken(t, key)
	if w := requestHTTP(h, "/v1/contexts/ctx_wfa:run", token, engine.Request{EmployeeID: "E1042", Inputs: machineInputs()}); w.Code != http.StatusOK {
		t.Fatal("REST run failed before quota", w.Code)
	}
	client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, h), "http://runtime.test", connect.WithGRPC())
	inputs, err := structpb.NewStruct(machineInputs())
	if err != nil {
		t.Fatal(err)
	}
	request := connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_wfa", EmployeeId: "E1042", Inputs: inputs})
	request.Header().Set("Authorization", "Bearer "+token)
	if _, err = client.RunContext(context.Background(), request); err != nil {
		t.Fatal(err)
	}
	list := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
	if w := requestHTTP(h, "/mcp", token, list); w.Code != http.StatusOK {
		t.Fatal("MCP consumed a separate quota", w.Code)
	}
	for _, path := range []string{"/v1/contexts/ctx_wfa:run", "/v1/contexts/ctx_wfa:resolve", "/v1/ask", "/mcp"} {
		w := requestHTTP(h, path, token, list)
		if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") != "1" {
			t.Fatal("REST/MCP quota bypass", path, w.Code)
		}
	}
	if _, err = client.RunContext(context.Background(), request); connect.CodeOf(err) != connect.CodeResourceExhausted {
		t.Fatal("RPC did not share the exhausted human quota", err)
	}
	// A replacement JWT and a different Preview subject retain the actor quota.
	claims := map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "owner", "email": "owner@example.test", "employee_id": "E1301", "roles": []string{"asker"}, "domains": []string{"HR"}, "preview": true, "preview_as": "another_subject", "exp": time.Now().Add(time.Minute).Unix()}
	preview := testutil.Token(t, key, "local-access", claims)
	if w := requestHTTP(h, "/mcp", preview, list); w.Code != http.StatusTooManyRequests {
		t.Fatal("token refresh or Preview subject reset actor quota", w.Code)
	}
	claims["sub"] = "other_owner"
	other := testutil.Token(t, key, "local-access", claims)
	if w := requestHTTP(h, "/mcp", other, list); w.Code != http.StatusOK {
		t.Fatal("a different verified actor inherited the quota", w.Code)
	}
	count := len(s.HumanLimit.subjects)
	if w := requestHTTP(h, "/mcp", "unverified-token", list); w.Code != http.StatusUnauthorized || len(s.HumanLimit.subjects) != count {
		t.Fatal("invalid identity populated quota state", w.Code)
	}
}

func TestMachineQuotaDoesNotShareHumanSubjectBucket(t *testing.T) {
	s, key, grant := machineService(t)
	s.HumanLimit, _ = frozenHumanLimiter(t, 1)
	h := s.Routes()
	list := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
	if w := requestHTTP(h, "/mcp", accessToken(t, key), list); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if w := requestHTTP(h, "/mcp", accessToken(t, key), list); w.Code != 429 {
		t.Fatal("human quota did not exhaust", w.Code)
	}
	if w := requestHTTP(h, "/mcp", machineToken(t, key, grant), list); w.Code != 200 {
		t.Fatal("human traffic exhausted machine registry quota", w.Code)
	}
}
