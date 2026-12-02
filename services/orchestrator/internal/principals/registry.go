// Package principals is the durable local control-plane mirror for machine grants.
// Authentication reads only this in-memory mirror; no DB lookup is on the answer path.
package principals

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"sync"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/identity"
)

var (
	ErrUnavailable = errors.New("machine principal registry is not synchronized")
	ErrDenied      = errors.New("machine principal grant is inactive or outside its scope")
	ErrRateLimited = errors.New("machine client rate limit reached")
	ErrStorage     = errors.New("machine principal storage is unavailable")
	ErrStale       = errors.New("machine principal grant version is stale or conflicts")
	safeID         = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,100}$`)
)

type bucket struct {
	tokens float64
	at     time.Time
}
type Registry struct {
	history map[string]contracts.MachinePrincipalGrant
	mu      sync.RWMutex
	updates sync.Mutex
	grants  map[string]contracts.MachinePrincipalGrant
	buckets map[string]bucket
	store   *delivery.Store
	ready   bool
	clock   func() time.Time
}

func Open(store *delivery.Store) (*Registry, error) {
	r := &Registry{grants: map[string]contracts.MachinePrincipalGrant{}, history: map[string]contracts.MachinePrincipalGrant{}, buckets: map[string]bucket{}, store: store, clock: time.Now}
	ids, err := store.IDs()
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		raw, err := store.Get(id)
		if err != nil {
			return nil, err
		}
		var grant contracts.MachinePrincipalGrant
		if json.Unmarshal(raw, &grant) != nil || validate(grant) != nil || id != storageID(grant) {
			return nil, errors.New("invalid persisted machine principal grant")
		}
		prior, exists := r.grants[grant.Id]
		if !exists || grant.GrantVersion > prior.GrantVersion {
			r.grants[grant.Id] = grant
			r.history[grant.Id] = grant
		}
	}
	return r, nil
}

func validate(g contracts.MachinePrincipalGrant) error {
	if !safeID.MatchString(g.Id) || (g.Kind != "app" && g.Kind != "agent") || g.GrantVersion < 1 || g.GrantVersion > 9007199254740991 || g.RateLimitPerSecond < 1 || g.RateLimitPerSecond > 100 {
		return errors.New("invalid machine principal identity, version or rate")
	}
	for _, role := range []string{"admin", "domain_admin", "context_owner", "policy_owner", "data_owner", "reviewer", "asker"} {
		if g.Id == role {
			return errors.New("machine IDs cannot shadow human role names")
		}
	}
	if len(g.Domains) < 1 || len(g.Domains) > 3 || len(g.AllowedContexts) < 1 || len(g.AllowedContexts) > 100 || len(g.EmployeeIds) < 1 || len(g.EmployeeIds) > 100 {
		return errors.New("machine scopes must be explicit bounded lists")
	}
	for _, domain := range g.Domains {
		if domain != "HR" && domain != "IT" && domain != "Finance" {
			return errors.New("machine domain is outside the canonical registry")
		}
	}
	for _, values := range [][]string{toStrings(g.Domains), g.AllowedContexts, g.EmployeeIds} {
		seen := map[string]bool{}
		for _, id := range values {
			if !safeID.MatchString(id) || seen[id] {
				return errors.New("machine scope IDs must be unique and cannot use wildcards")
			}
			seen[id] = true
		}
	}
	return nil
}

func toStrings(values []contracts.Domain) []string {
	out := make([]string, len(values))
	for i, v := range values {
		out[i] = string(v)
	}
	return out
}

func storageID(g contracts.MachinePrincipalGrant) string {
	sum := sha256.Sum256([]byte(g.Id))
	return "run_principal_" + hex.EncodeToString(sum[:16]) + "_" + strconv.FormatInt(g.GrantVersion, 10)
}

func same(a, b contracts.MachinePrincipalGrant) bool {
	aa, _ := json.Marshal(a)
	bb, _ := json.Marshal(b)
	return string(aa) == string(bb)
}

func normalize(g contracts.MachinePrincipalGrant) contracts.MachinePrincipalGrant {
	g.Domains = append([]contracts.Domain(nil), g.Domains...)
	sort.Slice(g.Domains, func(i, j int) bool { return g.Domains[i] < g.Domains[j] })
	g.AllowedContexts = append([]string(nil), g.AllowedContexts...)
	sort.Strings(g.AllowedContexts)
	g.EmployeeIds = append([]string(nil), g.EmployeeIds...)
	sort.Strings(g.EmployeeIds)
	return g
}

func (r *Registry) putLocked(g contracts.MachinePrincipalGrant) error {
	g = normalize(g)
	if err := validate(g); err != nil {
		return err
	}
	if prior, exists := r.history[g.Id]; exists {
		if g.GrantVersion < prior.GrantVersion || (g.GrantVersion == prior.GrantVersion && !same(g, prior)) {
			return ErrStale
		}
		if g.Kind != prior.Kind {
			return errors.New("machine principal kind cannot change")
		}
	}
	raw, err := json.Marshal(g)
	if err != nil {
		return err
	}
	if err = r.store.Put(storageID(g), raw); err != nil {
		return fmt.Errorf("%w: durable write failed", ErrStorage)
	}
	r.grants[g.Id] = g
	r.history[g.Id] = g
	return nil
}

func (r *Registry) Upsert(g contracts.MachinePrincipalGrant) error {
	r.updates.Lock()
	defer r.updates.Unlock()
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.putLocked(g)
}

// Synchronize serializes authoritative snapshot reads with grant pushes. Entries
// absent from the complete Studio snapshot disappear from the active mirror.
func (r *Registry) Synchronize(ctx context.Context, fetch func(context.Context) ([]contracts.MachinePrincipalGrant, error)) error {
	r.updates.Lock()
	defer r.updates.Unlock()
	grants, err := fetch(ctx)
	if err != nil {
		return err
	}
	next := map[string]contracts.MachinePrincipalGrant{}
	for _, g := range grants {
		if err = validate(g); err != nil {
			return err
		}
		if _, exists := next[g.Id]; exists {
			return errors.New("duplicate machine principal snapshot entry")
		}
		next[g.Id] = normalize(g)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.ready = false
	for _, g := range grants {
		if prior, exists := r.grants[g.Id]; exists && g.GrantVersion < prior.GrantVersion {
			return ErrStale
		}
		if err = r.putLocked(g); err != nil {
			return err
		}
	}
	r.grants = next
	for id := range r.buckets {
		if _, exists := next[id]; !exists {
			delete(r.buckets, id)
		}
	}
	r.ready = true
	return nil
}

func subset(values, allowed []string) bool {
	if len(values) == 0 {
		return false
	}
	set := map[string]bool{}
	for _, value := range allowed {
		set[value] = true
	}
	seen := map[string]bool{}
	for _, value := range values {
		if !set[value] || seen[value] {
			return false
		}
		seen[value] = true
	}
	return true
}

func (r *Registry) Authenticate(p identity.Principal) (identity.Principal, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.ready {
		return identity.Principal{}, ErrUnavailable
	}
	g, exists := r.grants[p.Subject]
	if !exists || !g.Active || g.Kind != p.CallerKind || g.GrantVersion != p.GrantVersion || len(p.Roles) != 0 || p.PreviewAs != "" || p.Preview || !subset(p.Domains, toStrings(g.Domains)) || !subset(p.AllowedContexts, g.AllowedContexts) || !subset(p.EmployeeIDs, g.EmployeeIds) {
		return identity.Principal{}, ErrDenied
	}
	now := r.clock()
	b, exists := r.buckets[g.Id]
	limit := float64(g.RateLimitPerSecond)
	if !exists {
		b = bucket{tokens: limit, at: now}
	} else {
		b.tokens += now.Sub(b.at).Seconds() * limit
		if b.tokens > limit {
			b.tokens = limit
		}
		b.at = now
	}
	if b.tokens < 1 {
		r.buckets[g.Id] = b
		return identity.Principal{}, ErrRateLimited
	}
	b.tokens--
	r.buckets[g.Id] = b
	p.MachineAuthorized = true
	if p.EmployeeID != "" && !identity.Contains(p.EmployeeIDs, p.EmployeeID) {
		return identity.Principal{}, ErrDenied
	}
	if p.EmployeeID == "" && len(p.EmployeeIDs) == 1 {
		p.EmployeeID = p.EmployeeIDs[0]
	}
	return p, nil
}
func (r *Registry) Ready() bool { r.mu.RLock(); defer r.mu.RUnlock(); return r.ready }
func (r *Registry) List() []contracts.MachinePrincipalGrant {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]contracts.MachinePrincipalGrant, 0, len(r.grants))
	for _, g := range r.grants {
		out = append(out, g)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Id < out[j].Id })
	return out
}

func (r *Registry) String() string { return fmt.Sprintf("machine registry (%d grants)", len(r.List())) }
