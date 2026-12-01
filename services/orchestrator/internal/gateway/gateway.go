// Package gateway isolates fixture reads, authorizes before cache access and
// returns only approved fields. Production connectors are intentionally absent.
package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"contextstudio/orchestrator/internal/identity"
)

var ErrForbidden = errors.New("data access denied")

type Source interface {
	ID() string
	Fetch(context.Context, string) (map[string]any, error)
}
type Result struct {
	Source string
	Data   map[string]any
	Err    error
	Ms     int64
	Cached bool
	AsOf   time.Time
}
type Request struct {
	Principal  identity.Principal
	EmployeeID string
	Mode       string
	Fields     map[string][]string
}
type cacheEntry struct {
	data map[string]any
	at   time.Time
}
type Gateway struct {
	sources map[string]Source
	timeout time.Duration
	ttl     time.Duration
	mu      sync.Mutex
	cache   map[string]cacheEntry
	clock   func() time.Time
}

func New(timeout, ttl time.Duration, sources ...Source) *Gateway {
	g := &Gateway{sources: map[string]Source{}, timeout: timeout, ttl: ttl, cache: map[string]cacheEntry{}, clock: time.Now}
	for _, s := range sources {
		g.sources[s.ID()] = s
	}
	return g
}
func copyFields(row map[string]any, fields []string) map[string]any {
	out := map[string]any{}
	for _, f := range fields {
		if v, ok := row[f]; ok {
			out[f] = v
		}
	}
	return out
}
func (g *Gateway) FetchAll(ctx context.Context, ids []string, req Request) []Result {
	out := make([]Result, len(ids))
	var wg sync.WaitGroup
	for i, id := range ids {
		wg.Add(1)
		go func(i int, id string) {
			defer wg.Done()
			start := g.clock()
			out[i].Source = id
			// Explicit fixture policy: role and identity checked before consulting the cache.
			if req.Principal.Subject == "" || (req.Mode != "live" && req.Mode != "test") || (req.EmployeeID != req.Principal.EmployeeID && !req.Principal.CanPreview()) || !req.Principal.HasDomain("HR") {
				out[i].Err = ErrForbidden
				return
			}
			if req.Mode == "test" && !req.Principal.HasRole("context_owner", "admin", "domain_admin", "reviewer") {
				out[i].Err = ErrForbidden
				return
			}
			fields := append([]string(nil), req.Fields[id]...)
			// The local catalog exposes business facts only. PII and unrecognized fields
			// are denied rather than copied into traces or packages.
			allowed := map[string]map[string]bool{"hris": {"employee_id": true, "date_of_joining": true, "employment_type": true}, "leave": {"employee_id": true, "pl_balance": true}, "remote": {"employee_id": true, "days_used": true}, "device": {"employee_id": true, "assigned_to": true, "vpn_enrolled": true}}
			for _, f := range fields {
				if !allowed[id][f] {
					out[i].Err = ErrForbidden
					return
				}
			}
			sort.Strings(fields)
			key := strings.Join([]string{req.Mode, req.Principal.Subject, id, req.EmployeeID, strings.Join(fields, ",")}, "|")
			g.mu.Lock()
			ce, ok := g.cache[key]
			g.mu.Unlock()
			if ok && start.Sub(ce.at) < g.ttl {
				out[i] = Result{Source: id, Data: copyFields(ce.data, fields), Cached: true, AsOf: ce.at}
				return
			}
			src, ok := g.sources[id]
			if !ok {
				out[i].Err = fmt.Errorf("source unavailable: %s", id)
				return
			}
			cctx, cancel := context.WithTimeout(ctx, g.timeout)
			defer cancel()
			row, err := src.Fetch(cctx, req.EmployeeID)
			data := copyFields(row, fields)
			asof := g.clock()
			if err == nil {
				g.mu.Lock()
				if len(g.cache) >= 4096 {
					g.cache = map[string]cacheEntry{}
				}
				g.cache[key] = cacheEntry{data: data, at: asof}
				g.mu.Unlock()
			}
			out[i] = Result{Source: id, Data: data, Err: err, Ms: g.clock().Sub(start).Milliseconds(), AsOf: asof}
		}(i, id)
	}
	wg.Wait()
	return out
}

type MemorySource struct {
	id   string
	rows map[string]map[string]any
}

func (m *MemorySource) ID() string { return m.id }
func (m *MemorySource) Fetch(ctx context.Context, id string) (map[string]any, error) {
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	default:
	}
	row, ok := m.rows[id]
	if !ok {
		return map[string]any{}, nil
	}
	return row, nil
}
func LoadDir(dir string) ([]Source, error) {
	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil {
		return nil, err
	}
	var out []Source
	for _, f := range files {
		raw, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		rows := map[string]map[string]any{}
		if err = json.Unmarshal(raw, &rows); err != nil {
			return nil, fmt.Errorf("%s: %w", f, err)
		}
		out = append(out, &MemorySource{id: strings.TrimSuffix(filepath.Base(f), ".json"), rows: rows})
	}
	return out, nil
}
