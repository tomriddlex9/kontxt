package principals

import (
	"context"
	"errors"
	"testing"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/identity"
)

func grant() contracts.MachinePrincipalGrant {
	return contracts.MachinePrincipalGrant{Id: "app_test", Kind: "app", Active: true, Domains: []contracts.Domain{"HR"}, AllowedContexts: []string{"ctx_wfa"}, EmployeeIds: []string{"E1042"}, RateLimitPerSecond: 2, GrantVersion: 1}
}

func subject() identity.Principal {
	return identity.Principal{Subject: "app_test", CallerKind: "app", Domains: []string{"HR"}, AllowedContexts: []string{"ctx_wfa"}, EmployeeIDs: []string{"E1042"}, GrantVersion: 1}
}

func registry(t *testing.T) (*Registry, *delivery.Store) {
	t.Helper()
	s, e := delivery.Open(t.TempDir(), make([]byte, 32), 1<<20)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() {
		if err := s.Close(); err != nil {
			t.Error(err)
		}
	})
	r, e := Open(s)
	if e != nil {
		t.Fatal(e)
	}
	return r, s
}

func syncGrant(r *Registry, gs ...contracts.MachinePrincipalGrant) error {
	return r.Synchronize(context.Background(), func(context.Context) ([]contracts.MachinePrincipalGrant, error) { return gs, nil })
}

func TestDurableMirrorRequiresAuthoritativeSync(t *testing.T) {
	r, s := registry(t)
	g := grant()
	if e := r.Upsert(g); e != nil {
		t.Fatal(e)
	}
	if _, e := r.Authenticate(subject()); !errors.Is(e, ErrUnavailable) {
		t.Fatal(e)
	}
	restored, e := Open(s)
	if e != nil {
		t.Fatal(e)
	}
	if restored.Ready() {
		t.Fatal("disk must not imply fresh authority")
	}
	if e = syncGrant(restored, g); e != nil {
		t.Fatal(e)
	}
	p, e := restored.Authenticate(subject())
	if e != nil || !p.MachineAuthorized || p.EmployeeID != "E1042" {
		t.Fatalf("%+v %v", p, e)
	}
	if e = syncGrant(restored); e != nil {
		t.Fatal(e)
	}
	if _, e = restored.Authenticate(subject()); !errors.Is(e, ErrDenied) {
		t.Fatal("absent entry accepted", e)
	}
	g.GrantVersion = 0
	if e = restored.Upsert(g); e == nil {
		t.Fatal("invalid version accepted")
	}
}

func TestVersionRotationDisableAndScopeDenials(t *testing.T) {
	r, _ := registry(t)
	g := grant()
	if e := syncGrant(r, g); e != nil {
		t.Fatal(e)
	}
	for _, change := range []func(*identity.Principal){func(p *identity.Principal) { p.Roles = []string{"admin"} }, func(p *identity.Principal) { p.Domains = []string{"IT"} }, func(p *identity.Principal) { p.AllowedContexts = []string{"ctx_other"} }, func(p *identity.Principal) { p.EmployeeIDs = []string{"E1107"} }, func(p *identity.Principal) { p.PreviewAs = "user_target" }, func(p *identity.Principal) { p.CallerKind = "agent" }, func(p *identity.Principal) { p.GrantVersion = 2 }} {
		p := subject()
		change(&p)
		if _, e := r.Authenticate(p); !errors.Is(e, ErrDenied) {
			t.Fatal("scope accepted", e)
		}
	}
	g.GrantVersion = 2
	if e := r.Upsert(g); e != nil {
		t.Fatal(e)
	}
	if _, e := r.Authenticate(subject()); !errors.Is(e, ErrDenied) {
		t.Fatal("old rotated token accepted")
	}
	p := subject()
	p.GrantVersion = 2
	if _, e := r.Authenticate(p); e != nil {
		t.Fatal(e)
	}
	g.Active = false
	g.GrantVersion = 3
	if e := r.Upsert(g); e != nil {
		t.Fatal(e)
	}
	p.GrantVersion = 3
	if _, e := r.Authenticate(p); !errors.Is(e, ErrDenied) {
		t.Fatal("disabled client accepted")
	}
	stale := grant()
	if e := r.Upsert(stale); !errors.Is(e, ErrStale) {
		t.Fatal(e)
	}
	if e := syncGrant(r); e != nil {
		t.Fatal(e)
	}
	if e := r.Upsert(stale); !errors.Is(e, ErrStale) {
		t.Fatal("lost high-water mark", e)
	}
}

func TestGrantValidationRateAndStorage(t *testing.T) {
	r, s := registry(t)
	g := grant()
	for _, change := range []func(*contracts.MachinePrincipalGrant){func(g *contracts.MachinePrincipalGrant) { g.Domains = []contracts.Domain{"Sales"} }, func(g *contracts.MachinePrincipalGrant) { g.AllowedContexts = []string{"*"} }, func(g *contracts.MachinePrincipalGrant) { g.EmployeeIds = []string{"E1042", "E1042"} }, func(g *contracts.MachinePrincipalGrant) { g.RateLimitPerSecond = 101 }} {
		bad := g
		change(&bad)
		if e := r.Upsert(bad); e == nil {
			t.Fatal("invalid grant accepted")
		}
	}
	if e := syncGrant(r, g); e != nil {
		t.Fatal(e)
	}
	now := time.Now()
	r.clock = func() time.Time { return now }
	for i := 0; i < 2; i++ {
		if _, e := r.Authenticate(subject()); e != nil {
			t.Fatal(e)
		}
	}
	if _, e := r.Authenticate(subject()); !errors.Is(e, ErrRateLimited) {
		t.Fatal(e)
	}
	now = now.Add(time.Second)
	if _, e := r.Authenticate(subject()); e != nil {
		t.Fatal(e)
	}
	conflict := g
	conflict.RateLimitPerSecond = 3
	if e := r.Upsert(conflict); !errors.Is(e, ErrStale) {
		t.Fatal("same-version mutation", e)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	g.GrantVersion = 2
	if e := r.Upsert(g); !errors.Is(e, ErrStorage) {
		t.Fatal("storage failure acknowledged", e)
	}
}

func TestGrantVersionJSONSafeBoundary(t *testing.T) {
	r, _ := registry(t)
	g := grant()
	g.GrantVersion = 9007199254740991
	if e := syncGrant(r, g); e != nil {
		t.Fatal(e)
	}
	p := subject()
	p.GrantVersion = g.GrantVersion
	if _, e := r.Authenticate(p); e != nil {
		t.Fatal(e)
	}
	g.GrantVersion++
	if e := r.Upsert(g); e == nil {
		t.Fatal("unsafe JSON integer accepted")
	}
}
