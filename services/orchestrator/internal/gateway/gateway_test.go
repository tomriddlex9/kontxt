package gateway

import (
	"context"
	"contextstudio/orchestrator/internal/identity"
	"errors"
	"testing"
	"time"
)

type testSource struct {
	calls int
	fail  bool
}

func (s *testSource) ID() string { return "hris" }
func (s *testSource) Fetch(ctx context.Context, id string) (map[string]any, error) {
	s.calls++
	if s.fail {
		return nil, errors.New("offline")
	}
	return map[string]any{"employment_type": "Full-time", "email": "private@example.test"}, nil
}
func TestCacheScopeAndAuthorization(t *testing.T) {
	src := &testSource{}
	g := New(time.Second, time.Minute, src)
	now := time.Now()
	g.clock = func() time.Time { return now }
	p := identity.Principal{Subject: "asker", EmployeeID: "E1042", Roles: []string{"asker"}, Domains: []string{"HR"}}
	req := Request{Principal: p, EmployeeID: "E1042", Mode: "live", Fields: map[string][]string{"hris": {"employment_type"}}}
	first := g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if first.Err != nil || first.Cached || first.Data["email"] != nil {
		t.Fatal("field projection failed")
	}
	cached := g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if !cached.Cached || src.calls != 1 || !cached.AsOf.Equal(first.AsOf) {
		t.Fatal("cache lost snapshot timestamp")
	}
	req.Principal.Domains = []string{"Finance"}
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; !errors.Is(got.Err, ErrForbidden) {
		t.Fatal("cache bypassed domain check")
	}
	req.Principal = p
	req.Mode = "test"
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; !errors.Is(got.Err, ErrForbidden) {
		t.Fatal("asker entered test mode")
	}
	req.Principal.Roles = []string{"context_owner"}
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; got.Cached || got.Err != nil {
		t.Fatal("test cache reused live record")
	}
	req.Mode = "live"
	now = now.Add(2 * time.Minute)
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; got.Cached || !got.AsOf.Equal(now) {
		t.Fatal("stale cache served")
	}
	req.Principal.Subject = "other"
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; got.Cached {
		t.Fatal("cross-principal cache reused")
	}
}
func TestGatewayMissingAndCancellation(t *testing.T) {
	src := &MemorySource{id: "hris", rows: map[string]map[string]any{}}
	g := New(time.Second, time.Minute, src)
	p := identity.Principal{Subject: "u", EmployeeID: "E1042", Roles: []string{"asker"}, Domains: []string{"HR"}}
	req := Request{Principal: p, EmployeeID: "E1042", Mode: "live", Fields: map[string][]string{"hris": {"employee_id"}}}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	got := g.FetchAll(ctx, []string{"hris"}, req)[0]
	if !errors.Is(got.Err, context.Canceled) {
		t.Fatal("cancellation ignored")
	}
	got = g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if got.Err != nil || len(got.Data) != 0 {
		t.Fatal("missing record should remain missing")
	}
}
