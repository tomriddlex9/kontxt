package engine

import (
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/inputschema"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/rules"
)

const SensitiveOutputMessage = "Output expressions cannot expose sensitive facts; choose a non-sensitive output"

var ErrSensitiveOutput = errors.New("output expressions cannot expose sensitive facts; choose a non-sensitive output")

type Plan struct {
	inputs     *inputschema.Validator
	M          manifest.Manifest
	order      []int
	programs   []rules.Program
	conditions []rules.Program
	chains     []rules.Program
	output     rules.Program
}
type Engine struct {
	retired  map[string]bool
	gw       *gateway.Gateway
	compiler rules.Compiler
	key      ed25519.PublicKey
	mu       sync.RWMutex
	plans    map[string]map[string]*Plan
	clock    func() time.Time
}

func New(gw *gateway.Gateway, c rules.Compiler, key ed25519.PublicKey) *Engine {
	return &Engine{gw: gw, compiler: c, key: key, plans: map[string]map[string]*Plan{}, retired: map[string]bool{}, clock: time.Now}
}
func (e *Engine) Load(m manifest.Manifest) error { return e.LoadDurable(m, nil) }

// LoadDurable validates/compiles first, then persists and activates under one publication lock.
func (e *Engine) LoadDurable(m manifest.Manifest, persist func(manifest.Manifest) error) error {
	if err := m.Verify(e.key); err != nil {
		return err
	}
	// Detach maps and slices from the publisher/caller before retaining a signed plan.
	raw, err := json.Marshal(m)
	if err != nil {
		return err
	}
	var frozen manifest.Manifest
	if err = json.Unmarshal(raw, &frozen); err != nil {
		return err
	}
	m = frozen
	validator, err := inputschema.Compile(m.Intent.InputSchema)
	if err != nil {
		return err
	}
	p := &Plan{M: m, inputs: validator}
	indexes := map[string]int{}
	for i, r := range m.Rules {
		prg, err := e.compiler.Compile(r.CEL)
		if err != nil {
			return fmt.Errorf("rule %s: %w", r.ID, err)
		}
		p.programs = append(p.programs, prg)
		indexes[r.ID] = i
	}
	for _, id := range m.Execution.Order {
		p.order = append(p.order, indexes[id])
	}
	for _, c := range m.Conditions {
		expr := c.When
		if expr == "" {
			expr = "true"
		}
		prg, err := e.compiler.Compile(expr)
		if err != nil {
			return fmt.Errorf("condition: %w", err)
		}
		p.conditions = append(p.conditions, prg)
	}
	for _, chain := range m.Chains {
		program, err := e.compiler.Compile(chain.When)
		if err != nil {
			return fmt.Errorf("chain condition: %w", err)
		}
		p.chains = append(p.chains, program)
	}
	if m.Intent.OutputExpr != "" {
		program, err := e.compiler.Compile(m.Intent.OutputExpr)
		if err != nil {
			return fmt.Errorf("output expression: %w", err)
		}
		for _, b := range m.Bindings {
			if b.PII {
				for _, access := range program.Accesses() {
					if access == b.Var || strings.HasPrefix(b.Var, access+".") || strings.HasPrefix(access, b.Var+".") {
						return ErrSensitiveOutput
					}
				}
			}
		}
		p.output = program
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.retired[m.ContextID] {
		return ErrRetired
	}
	if err := e.validateGraph(p); err != nil {
		return err
	}
	if e.plans[m.ContextID] == nil {
		e.plans[m.ContextID] = map[string]*Plan{}
	}
	if old, ok := e.plans[m.ContextID][m.Version]; ok {
		if old.M.Hash == m.Hash {
			if persist != nil {
				return persist(m)
			}
			return nil
		}
		return errors.New("context versions are immutable; publish or test with a new version")
	}
	if persist != nil {
		if err := persist(m); err != nil {
			return err
		}
	}
	e.plans[m.ContextID][m.Version] = p
	return nil
}

func permitted(m manifest.Manifest, p identity.Principal) bool {
	domain := false
	for _, d := range m.Governance.Domains {
		if p.HasDomain(d) {
			domain = true
		}
	}
	if p.IsMachine() {
		return domain && p.MachineAuthorized && identity.Contains(p.AllowedContexts, m.ContextID) && identity.Contains(m.Governance.Callers, p.Subject)
	}
	return domain && p.HasRole(m.Governance.Callers...)
}

func versionLess(a, b string) bool {
	aa := strings.Split(strings.SplitN(a, "-", 2)[0], ".")
	bb := strings.Split(strings.SplitN(b, "-", 2)[0], ".")
	for i := 0; i < 3; i++ {
		x, _ := strconv.Atoi(aa[i])
		y, _ := strconv.Atoi(bb[i])
		if x != y {
			return x < y
		}
	}
	return false
}

func (e *Engine) Contexts(p identity.Principal) []manifest.Manifest {
	e.mu.RLock()
	defer e.mu.RUnlock()
	out := []manifest.Manifest{}
	for id, versions := range e.plans {
		if e.retired[id] {
			continue
		}
		var best *Plan
		for _, plan := range versions {
			if plan.M.Status == "live" && permitted(plan.M, p) && plan.M.Governance.EffectiveFrom <= e.clock().UTC().Format("2006-01-02") && (best == nil || versionLess(best.M.Version, plan.M.Version)) {
				best = plan
			}
		}
		if best != nil {
			out = append(out, best.M)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ContextID < out[j].ContextID })
	return out
}

func (e *Engine) resolve(id string, req Request, p identity.Principal) (*Plan, error) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if e.retired[id] {
		return nil, ErrRetired
	}
	versions, ok := e.plans[id]
	if !ok {
		return nil, ErrUnknownContext
	}
	var best *Plan
	for v, plan := range versions {
		if req.Version != "" && v != req.Version {
			continue
		}
		if req.Mode != "test" && plan.M.Status != "live" {
			continue
		}
		if plan.M.Status == "test" && req.Version == "" {
			continue
		}
		if !permitted(plan.M, p) {
			continue
		}
		if req.Mode != "test" && plan.M.Governance.EffectiveFrom > e.clock().UTC().Format("2006-01-02") {
			continue
		}
		if best == nil || versionLess(best.M.Version, v) {
			best = plan
		}
	}
	if best == nil {
		return nil, ErrUnknownContext
	}
	return best, nil
}

func (e *Engine) validateGraph(candidate *Plan) error {
	graph := map[string]*Plan{}
	for _, versions := range e.plans {
		for _, p := range versions {
			graph[p.M.ContextID+"@"+p.M.Version] = p
		}
	}
	graph[candidate.M.ContextID+"@"+candidate.M.Version] = candidate
	var visit func(string, int, map[string]bool) error
	visit = func(key string, depth int, path map[string]bool) error {
		if depth > 2 {
			return errors.New("context chain depth exceeds 2")
		}
		if path[key] {
			return errors.New("context chain cycle")
		}
		p := graph[key]
		if p == nil {
			return nil
		}
		next := map[string]bool{}
		for k, v := range path {
			next[k] = v
		}
		next[key] = true
		for _, c := range p.M.Chains {
			if err := visit(c.ContextID+"@"+c.Version, depth+1, next); err != nil {
				return err
			}
		}
		return nil
	}
	for key := range graph {
		if err := visit(key, 0, map[string]bool{}); err != nil {
			return err
		}
	}
	return nil
}

func (e *Engine) Retire(id string) { e.mu.Lock(); defer e.mu.Unlock(); e.retired[id] = true }

// InputSchema returns a detached schema for the exact caller-selected cached
// version. Reading a question never infers a clone's shape from its identifier.
func (e *Engine) InputSchema(id string, req Request, p identity.Principal) (map[string]any, error) {
	if req.Mode == "test" && !p.HasRole("context_owner", "admin", "domain_admin", "reviewer") {
		return nil, ErrForbidden
	}
	plan, err := e.resolve(id, req, p)
	if err != nil {
		return nil, err
	}
	raw, err := json.Marshal(plan.M.Intent.InputSchema)
	if err != nil {
		return nil, err
	}
	var schema map[string]any
	err = json.Unmarshal(raw, &schema)
	return schema, err
}

// ReaderShape resolves in-document refs/applicators for bounded question parsing.
// It is metadata only: execution always validates with the complete compiled schema.
func (e *Engine) ReaderShape(id string, req Request, p identity.Principal) (map[string]any, error) {
	if req.Mode == "test" && !p.HasRole("context_owner", "admin", "domain_admin", "reviewer") {
		return nil, ErrForbidden
	}
	plan, err := e.resolve(id, req, p)
	if err != nil {
		return nil, err
	}
	return plan.inputs.ReaderShape(), nil
}
