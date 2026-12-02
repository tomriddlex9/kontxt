package gateway

import (
	"context"
	"errors"
	"testing"
	"time"

	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/policy"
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

func TestPhysicallySeparateTestSources(t *testing.T) {
	live := &MemorySource{id: "hris", rows: map[string]map[string]any{"E1": {"employment_type": "Live-value"}, "TEST_BOUNDARY": {"employment_type": "must-not-read"}}}
	test := &MemorySource{id: "hris", rows: map[string]map[string]any{"E1": {"employment_type": "Test-value"}, "TEST_BOUNDARY": {"employment_type": "Test-person"}}}
	g := NewWithTestSources(time.Second, time.Minute, []Source{live}, []Source{test})
	req := Request{Principal: identity.Principal{Subject: "owner", EmployeeID: "E1", Roles: []string{"context_owner"}, Domains: []string{"Finance"}}, ContextDomains: []string{"Finance"}, ContextCallers: []string{"context_owner"}, EmployeeID: "E1", Mode: "live", Fields: map[string][]string{"hris": {"employment_type"}}, Grants: []policy.Grant{{DataProduct: "hris", Mode: "live", Fields: []string{"employment_type"}}, {DataProduct: "hris", Mode: "test", Fields: []string{"employment_type"}}}}
	got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if got.Err != nil || got.Data["employment_type"] != "Live-value" {
		t.Fatalf("live registry wrong: %+v", got)
	}
	req.Mode = "test"
	got = g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if got.Err != nil || got.Cached || got.Data["employment_type"] != "Test-value" {
		t.Fatalf("test read live registry: %+v", got)
	}
	req.EmployeeID = "TEST_BOUNDARY"
	got = g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if got.Err != nil || got.Data["employment_type"] != "Test-person" {
		t.Fatal("test fixture unavailable")
	}
	req.Mode = "live"
	got = g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if !errors.Is(got.Err, ErrForbidden) {
		t.Fatal("synthetic person reached live registry")
	}
	req.EmployeeID = "E1"
	req.Mode = "test"
	req.Grants = req.Grants[:1]
	got = g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if !errors.Is(got.Err, ErrForbidden) {
		t.Fatal("cached test value bypassed revoked mode grant")
	}
}

func TestPerFieldFreshnessOverridesSource(t *testing.T) {
	src := &testSource{}
	g := New(time.Second, time.Minute, src)
	now := time.Now()
	g.clock = func() time.Time { return now }
	if err := g.SetMaxStaleness(map[string]time.Duration{"hris": time.Minute, "hris.employment_type": 5 * time.Second}); err != nil {
		t.Fatal(err)
	}
	req := Request{Principal: identity.Principal{Subject: "u", EmployeeID: "E1042", Roles: []string{"asker"}, Domains: []string{"HR"}}, EmployeeID: "E1042", Mode: "live", Fields: map[string][]string{"hris": {"employment_type"}}}
	_ = g.FetchAll(context.Background(), []string{"hris"}, req)
	now = now.Add(4 * time.Second)
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; !got.Cached {
		t.Fatal("fresh field missed cache")
	}
	now = now.Add(2 * time.Second)
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; got.Cached {
		t.Fatal("stale field served within broader product age")
	}
	if err := g.SetMaxStaleness(map[string]time.Duration{"unknown": time.Second}); err == nil {
		t.Fatal("unknown freshness source accepted")
	}
	if err := g.SetMaxStaleness(map[string]time.Duration{"hris": 0}); err != nil {
		t.Fatal(err)
	}
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; got.Cached {
		t.Fatal("zero max age did not force live read")
	}
}

type blockedSource struct{ release <-chan struct{} }

func (s blockedSource) ID() string { return "hris" }
func (s blockedSource) Fetch(context.Context, string) (map[string]any, error) {
	<-s.release
	return map[string]any{"employment_type": "Full-time"}, nil
}

func TestConnectorIgnoringCancellationCannotHoldResponse(t *testing.T) {
	release := make(chan struct{})
	defer close(release)
	g := New(10*time.Millisecond, time.Minute, blockedSource{release})
	req := Request{Principal: identity.Principal{Subject: "u", EmployeeID: "E1042", Roles: []string{"asker"}, Domains: []string{"HR"}}, EmployeeID: "E1042", Mode: "live", Fields: map[string][]string{"hris": {"employment_type"}}}
	start := time.Now()
	got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]
	if !errors.Is(got.Err, context.DeadlineExceeded) || time.Since(start) > time.Second {
		t.Fatal("uncooperative source held response past deadline")
	}
}

func TestExplicitEmptyGrantNeverUsesLegacyAllowance(t *testing.T) {
	g := New(time.Second, time.Minute, &testSource{})
	req := Request{Principal: identity.Principal{Subject: "u", EmployeeID: "E1042", Roles: []string{"asker"}, Domains: []string{"HR"}}, EmployeeID: "E1042", Mode: "live", Fields: map[string][]string{"hris": {"employment_type"}}}
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; got.Err != nil {
		t.Fatal("legacy synthetic grant unavailable")
	}
	req.ExplicitAccess = true
	req.Grants = []policy.Grant{}
	if got := g.FetchAll(context.Background(), []string{"hris"}, req)[0]; !errors.Is(got.Err, ErrForbidden) {
		t.Fatal("empty explicit grant reused legacy allowance or cached values")
	}
}
