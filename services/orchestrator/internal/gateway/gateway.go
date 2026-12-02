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
	"contextstudio/orchestrator/internal/policy"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"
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
	ContextID      string
	ExplicitAccess bool
	ContextDomains []string
	ContextCallers []string
	Grants         []policy.Grant
	Principal      identity.Principal
	EmployeeID     string
	Mode           string
	Fields         map[string][]string
}
type cacheEntry struct {
	data map[string]any
	at   time.Time
}
type Gateway struct {
	testSources  map[string]Source
	authz        *policy.Authorizer
	testDefaults bool
	workers      chan struct{}
	maxStaleness map[string]time.Duration
	sources      map[string]Source
	timeout      time.Duration
	ttl          time.Duration
	mu           sync.Mutex
	cache        map[string]cacheEntry
	clock        func() time.Time
}

// New is a convenience for unit tests using synthetic fixtures. The server
// always uses NewWithTestSources with physically separate source directories.
func New(timeout, ttl time.Duration, sources ...Source) *Gateway {
	g := NewWithTestSources(timeout, ttl, sources, sources)
	g.testDefaults = true
	return g
}

func NewWithTestSources(timeout, ttl time.Duration, live, test []Source) *Gateway {
	authz, err := policy.New()
	if err != nil {
		panic("invalid embedded OPA policy: " + err.Error())
	}
	g := &Gateway{sources: map[string]Source{}, testSources: map[string]Source{}, authz: authz, timeout: timeout, ttl: ttl, cache: map[string]cacheEntry{}, workers: make(chan struct{}, 32), maxStaleness: map[string]time.Duration{}, clock: time.Now}
	for _, s := range live {
		g.sources[s.ID()] = s
	}
	for _, s := range test {
		g.testSources[s.ID()] = s
	}
	return g
}

// The legacy fixture allowance is deliberately limited to this synthetic catalog.
var fixtureFields = map[string]map[string]bool{"hris": {"employee_id": true, "date_of_joining": true, "employment_type": true}, "leave": {"employee_id": true, "pl_balance": true}, "remote": {"employee_id": true, "days_used": true}, "device": {"employee_id": true, "assigned_to": true, "vpn_enrolled": true}}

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
			wallStart := time.Now()
			fetchCtx, span := otel.Tracer("contextstudio/data-gateway").Start(ctx, "data.fetch", trace.WithAttributes(attribute.String("data.product", id), attribute.String("run.mode", req.Mode)))
			defer span.End()
			defer func() {
				result := out[i]
				status := "ok"
				if result.Err != nil {
					status = "error"
				}
				span.SetAttributes(attribute.String("data.status", status), attribute.Bool("data.cached", result.Cached))
				attrs := metric.WithAttributes(attribute.String("data.product", id), attribute.String("run.mode", req.Mode), attribute.String("status", status))
				dataReads.Add(fetchCtx, 1, attrs)
				dataLatency.Record(fetchCtx, float64(time.Since(wallStart).Microseconds())/1000, attrs)
				if result.Cached {
					dataCacheHits.Add(fetchCtx, 1, attrs)
				}
				if !result.AsOf.IsZero() {
					dataFreshness.Record(fetchCtx, g.clock().Sub(result.AsOf).Seconds(), attrs)
				}
			}()
			out[i].Source = id
			fields := append([]string(nil), req.Fields[id]...)
			sort.Strings(fields)
			domains := req.ContextDomains
			callers := req.ContextCallers
			if g.testDefaults && len(domains) == 0 {
				domains = []string{"HR"}
				callers = []string{"asker", "context_owner", "admin", "domain_admin", "reviewer"}
			}
			grants := req.Grants
			if len(grants) == 0 && !req.ExplicitAccess && !req.Principal.IsMachine() { // Existing signed local artifacts predate explicit grants.
				known := false
				for _, d := range domains {
					if d == "HR" {
						known = true
					}
				}
				for _, f := range fields {
					if !fixtureFields[id][f] {
						known = false
					}
				}
				if known {
					grants = []policy.Grant{{DataProduct: id, Mode: req.Mode, Fields: fields}}
				}
			}
			if err := ctx.Err(); err != nil {
				out[i].Err = err
				return
			}
			if req.Principal.IsMachine() && !req.Principal.MachineAuthorized {
				out[i].Err = ErrForbidden
				return
			}
			allowed, err := g.authz.Allow(fetchCtx, policy.Input{ContextID: req.ContextID, Principal: req.Principal, ContextDomains: domains, ContextCallers: callers, EmployeeID: req.EmployeeID, Mode: req.Mode, DataProduct: id, Fields: fields, Grants: grants})
			if err != nil || !allowed {
				if ctx.Err() != nil {
					out[i].Err = ctx.Err()
					return
				}
				out[i].Err = ErrForbidden
				return
			}

			key := strings.Join([]string{req.Mode, req.Principal.Subject, id, req.EmployeeID, strings.Join(fields, ",")}, "|")
			g.mu.Lock()
			ce, ok := g.cache[key]
			ttl := g.ttl
			if configured, exists := g.maxStaleness[id]; exists {
				ttl = configured
			}
			for _, field := range fields {
				if configured, exists := g.maxStaleness[id+"."+field]; exists && configured < ttl {
					ttl = configured
				}
			}
			g.mu.Unlock()
			if ok && start.Sub(ce.at) < ttl {
				out[i] = Result{Source: id, Data: copyFields(ce.data, fields), Cached: true, AsOf: ce.at}
				return
			}
			registry := g.sources
			if req.Mode == "test" {
				registry = g.testSources
			}
			src, ok := registry[id]
			if !ok {
				out[i].Err = fmt.Errorf("source unavailable: %s", id)
				return
			}
			cctx, cancel := context.WithTimeout(fetchCtx, g.timeout)
			defer cancel()
			row, err := g.fetchBounded(cctx, src, req.EmployeeID)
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

// SetMaxStaleness sets source or source.field maximum cache ages at startup.
// A stricter field age wins over the data-product age. Zero forces a live read.
func (g *Gateway) SetMaxStaleness(config map[string]time.Duration) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	next := map[string]time.Duration{}
	for path, age := range config {
		source := strings.SplitN(path, ".", 2)[0]
		if age < 0 {
			return errors.New("maximum staleness cannot be negative")
		}
		if g.sources[source] == nil && g.testSources[source] == nil {
			return fmt.Errorf("unknown freshness source %s", source)
		}
		next[path] = age
	}
	g.maxStaleness = next
	return nil
}

var (
	dataReads, _     = otel.Meter("contextstudio/data-gateway").Int64Counter("context.data.reads")
	dataCacheHits, _ = otel.Meter("contextstudio/data-gateway").Int64Counter("context.data.cache_hits")
	dataLatency, _   = otel.Meter("contextstudio/data-gateway").Float64Histogram("context.data.read_ms")
	dataFreshness, _ = otel.Meter("contextstudio/data-gateway").Float64Histogram("context.data.freshness_seconds")
)

// A connector that fails to honor cancellation cannot hold the response open or
// create unbounded leaked workers. Stuck workers retain one of 32 permits.
func (g *Gateway) fetchBounded(ctx context.Context, source Source, employee string) (map[string]any, error) {
	select {
	case g.workers <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	type reply struct {
		data map[string]any
		err  error
	}
	ready := make(chan reply, 1)
	go func() {
		defer func() {
			<-g.workers
			if recover() != nil {
				ready <- reply{err: errors.New("data product connector failed")}
			}
		}()
		data, err := source.Fetch(ctx, employee)
		ready <- reply{data, err}
	}()
	select {
	case r := <-ready:
		return r.data, r.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
