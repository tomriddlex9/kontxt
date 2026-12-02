package engine

import (
	"context"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/rules"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
	"strings"
	"time"
)

func randomID(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func (e *Engine) Run(ctx context.Context, id string, req Request, principal identity.Principal) (*Result, error) {
	return e.run(ctx, id, req, principal, 0, map[string]bool{})
}
func (e *Engine) run(ctx context.Context, id string, req Request, principal identity.Principal, depth int, path map[string]bool) (result *Result, runErr error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	start := time.Now()
	tracer := otel.Tracer("contextstudio/orchestrator")
	ctx, span := tracer.Start(ctx, "context.run", trace.WithAttributes(attribute.String("context.id", id)))
	defer func() {
		if runErr != nil {
			span.SetStatus(codes.Error, "run failed")
		} else if result != nil {
			span.SetAttributes(attribute.String("context.version", result.Context.Version), attribute.String("outcome.status", result.Outcome.Status), attribute.String("outcome.type", result.Outcome.Type), attribute.String("run.id", result.RunID))
		}
		span.End()
	}()
	if req.Mode == "" {
		req.Mode = "live"
	}
	if req.Mode != "live" && req.Mode != "test" {
		return nil, fmt.Errorf("invalid mode")
	}
	if req.Today != "" && req.Mode != "test" {
		return nil, fmt.Errorf("today is only accepted in test mode")
	}
	if principal.IsMachine() && req.Mode != "live" {
		return nil, ErrForbidden
	}
	if req.Mode == "test" && !principal.HasRole("context_owner", "admin", "domain_admin", "reviewer") {
		return nil, ErrForbidden
	}
	if req.EmployeeID == "" {
		req.EmployeeID = principal.EmployeeID
		if principal.IsMachine() && req.EmployeeID == "" {
			return nil, fmt.Errorf("send employee_id from the client's explicit employee scope")
		}
	}
	if req.Mode == "live" && strings.HasPrefix(req.EmployeeID, "TEST_") {
		return nil, ErrForbidden
	}
	if req.EmployeeID == "" || !principal.CanUseEmployee(req.EmployeeID) {
		return nil, ErrForbidden
	}
	p, err := e.resolve(id, req, principal)
	if err != nil {
		return nil, err
	}
	m := p.M
	if depth > 2 || path[m.ContextID+"@"+m.Version] {
		return nil, errors.New("chain exceeds maximum depth or contains a cycle")
	}
	nextPath := map[string]bool{}
	for k, v := range path {
		nextPath[k] = v
	}
	nextPath[m.ContextID+"@"+m.Version] = true
	if err := p.inputs.Validate(req.Inputs); err != nil {
		return nil, err
	}
	today := e.clock().UTC().Format("2006-01-02")
	if req.Today != "" {
		if _, err := time.Parse("2006-01-02", req.Today); err != nil {
			return nil, fmt.Errorf("invalid test date")
		}
		today = req.Today
	}
	kind := principal.CallerKind
	if kind == "" {
		kind = "user"
	}
	inputs := map[string]any{}
	for k, v := range req.Inputs {
		inputs[k] = v
	}
	sensitiveInputs := false
	for _, b := range m.Bindings {
		if b.PII {
			field := ""
			if b.Source == "question" {
				field = b.Field
			}
			if b.Source == "derived" {
				_, argument, ok := strings.Cut(b.Expr, "(request.")
				if ok {
					field = strings.TrimSuffix(argument, ")")
				}
			}
			if _, exists := inputs[field]; field != "" && exists {
				inputs[field] = "[redacted]"
				sensitiveInputs = true
			}
		}
	}
	res := &Result{CreatedAt: start.UTC().Format(time.RFC3339Nano), CallerID: principal.Subject, CallerKind: kind, Mode: req.Mode, RunID: "run_" + randomID(12), TraceID: randomID(16), Context: ContextRef{m.ContextID, m.Name, m.Version}, Outcome: Outcome{Type: m.Intent.OutcomeType, Value: "yes", Status: "answered"}, Conditions: []Condition{}, Rules: []RuleResult{}, Facts: []Fact{}, Missing: []Missing{}, Citations: []Citation{}, Steps: []Step{}, Inputs: inputs}
	res.SensitiveInputs = sensitiveInputs
	if principal.IsMachine() {
		res.PrincipalGrantVersion = principal.GrantVersion
	}
	if principal.PreviewAs != "" {
		res.Preview = &Preview{ActorID: principal.Subject, SubjectID: principal.PreviewAs, EmployeeID: principal.EmployeeID}
	}
	if span.SpanContext().IsValid() {
		res.TraceID = span.SpanContext().TraceID().String()
	}
	mark := func(n int, label string, r int, since time.Time, status, detail string) {
		ms := float64(time.Since(since).Nanoseconds()) / 1e6
		// Question parsing runs in the transport use case before Engine.Run.
		// Preserve that measured duration without inventing span timestamps.
		if n == 2 && req.QuestionRead {
			ms = req.QuestionReadMS
		}
		_, child := tracer.Start(ctx, label, trace.WithTimestamp(since), trace.WithAttributes(attribute.Int("requirement", r), attribute.Int("step", n), attribute.String("status", status), attribute.Float64("step.duration_ms", ms)))
		child.End(trace.WithTimestamp(time.Now()))
		res.Steps = append(res.Steps, Step{n, label, r, ms, status, detail})
	}
	mark(1, "Resolve Manifest version", 1, start, "ok", m.ContextID+"@"+m.Version+", signature verified")
	readStatus, readDetail := "skip", "Validated structured inputs supplied"
	if req.QuestionRead {
		readStatus = "ok"
		readDetail = "Bounded local reader ran before evaluation; measured parser duration, inputs checked against the cached Manifest schema"
	}
	mark(2, "Read question", 2, time.Now(), readStatus, readDetail)
	mark(3, "Plan approved rule order", 6, time.Now(), "ok", fmt.Sprintf("%d approved rules; preconditions, rules, then explicit exception predicates", len(p.order)))
	mark(4, "Load pinned rules", 3, time.Now(), "ok", "Programs compiled before requests")
	fields := requiredFields(m)
	tf := time.Now()
	results := e.gw.FetchAll(ctx, m.Sources, gateway.Request{ContextID: m.ContextID, Principal: principal, EmployeeID: req.EmployeeID, Mode: req.Mode, Fields: fields, ContextDomains: m.Governance.Domains, ContextCallers: m.Governance.Callers, Grants: m.Governance.Access, ExplicitAccess: m.ExplicitAccess()})
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	status := "ok"
	for _, r := range results {
		if errors.Is(r.Err, gateway.ErrForbidden) {
			return nil, ErrForbidden
		}
		if r.Err != nil {
			status = "error"
		} else if len(r.Data) == 0 && status == "ok" {
			status = "warn"
		}
	}
	detail := "Authorized fields fetched in parallel"
	if status == "error" {
		detail = "One or more sources failed; required facts unavailable"
	} else if status == "warn" {
		detail = "One or more expected records were absent"
	}
	mark(5, "Fetch data through gateway", 4, tf, status, detail)
	tj := time.Now()
	joined, linkMissing := joinRecords(m, results)
	vars, missing, facts := bind(m, joined, req, today, e.clock())
	missing = append(missing, linkMissing...)
	res.Missing = missing
	res.Facts = facts
	joinStatus, joinDetail := "ok", "Authorized records linked on the declared keys; fixture evaluation date "+today
	if len(linkMissing) > 0 {
		joinStatus = "warn"
		joinDetail = "A declared record link is missing or mismatched; unavailable records were excluded"
	}
	mark(6, "Join fixture records", 5, tj, joinStatus, joinDetail)
	te := time.Now()
	failed, err := evaluateRules(ctx, p, vars, res)
	if err != nil {
		return nil, err
	}
	if len(res.Missing) > 0 {
		res.Outcome.Value = "cant_decide"
	} else if failed {
		res.Outcome.Value = "no"
	} else {
		for i, c := range m.Conditions {
			ok, err := p.conditions[i].Eval(vars)
			if err != nil {
				if rules.IsMissing(err) {
					res.Missing = append(res.Missing, Missing{c.Text, "Context owner"})
					continue
				}
				return nil, fmt.Errorf("condition evaluation failed")
			}
			if ok {
				res.Conditions = append(res.Conditions, Condition{c.Text, c.Policy})
			}
		}
		if len(res.Missing) > 0 {
			res.Outcome.Value = "cant_decide"
			res.Conditions = []Condition{}
		} else if len(res.Conditions) > 0 {
			res.Outcome.Value = "yes_with_conditions"
		}
	}
	evalStatus := "ok"
	if res.Outcome.Value == "cant_decide" {
		evalStatus = "warn"
	}
	mark(7, "Evaluate approved CEL rules", 7, te, evalStatus, fmt.Sprintf("%d rule results", len(res.Rules)))
	chainStart := time.Now()
	chainStatus := "skip"
	chainDetail := "No chains in this Manifest"
	for i, chain := range m.Chains {
		ok, err := p.chains[i].Eval(vars)
		if err != nil {
			res.Missing = append(res.Missing, Missing{"Chained Context condition could not be resolved", "Context owner"})
			res.Outcome.Value = "cant_decide"
			chainStatus = "warn"
			continue
		}
		if !ok {
			continue
		}
		childReq := req
		childReq.QuestionRead = false
		childReq.QuestionReadMS = 0
		childReq.Version = chain.Version
		childPlan, err := e.resolve(chain.ContextID, childReq, principal)
		if err != nil {
			res.Missing = append(res.Missing, Missing{"Chained Context " + chain.ContextID + " is unavailable", "Context owner"})
			res.Outcome.Value = "cant_decide"
			chainStatus = "warn"
			continue
		}
		boundFields := []string{}
		for _, binding := range childPlan.M.Bindings {
			if binding.Source == "question" {
				boundFields = append(boundFields, binding.Field)
			}
		}
		childReq.Inputs = childPlan.inputs.Project(req.Inputs, boundFields)
		child, err := e.run(ctx, chain.ContextID, childReq, principal, depth+1, nextPath)
		if err != nil {
			res.Missing = append(res.Missing, Missing{"Chained Context " + chain.ContextID + " could not run", "Context owner"})
			res.Outcome.Value = "cant_decide"
			chainStatus = "warn"
			continue
		}
		mergeChild(res, child)
		if child.SensitiveInputs {
			res.SensitiveInputs = true
			for field, value := range child.Inputs {
				if value == "[redacted]" {
					if _, exists := res.Inputs[field]; exists {
						res.Inputs[field] = value
					}
				}
			}
		}
		chainStatus = "ok"
		chainDetail = "Pinned child run " + child.RunID
	}
	if len(res.Missing) > 0 {
		res.Outcome.Value = "cant_decide"
	}
	if res.Outcome.Value == "cant_decide" || res.Outcome.Value == "no" {
		res.Conditions = []Condition{}
	}
	mark(8, "Call chained Contexts", 8, chainStart, chainStatus, chainDetail)
	if m.Intent.OutcomeType != "eligibility" {
		switch res.Outcome.Value {
		case "cant_decide":
			res.Outcome = Outcome{Type: m.Intent.OutcomeType, Value: nil, Status: "cant_decide"}
		case "no":
			res.Outcome = Outcome{Type: m.Intent.OutcomeType, Value: nil, Status: "not_applicable"}
		default:
			value, err := p.output.EvalValue(vars)
			if err != nil {
				if rules.IsMissing(err) {
					res.Missing = append(res.Missing, Missing{"Output expression requires a missing fact", "Context owner"})
					res.Outcome = Outcome{Type: m.Intent.OutcomeType, Value: nil, Status: "cant_decide"}
				} else {
					return nil, errors.New("output expression evaluation failed")
				}
			} else {
				normalized, err := normalizeOutput(m.Intent.OutcomeType, value)
				if err != nil {
					return nil, err
				}
				res.Outcome = Outcome{Type: m.Intent.OutcomeType, Value: normalized, Status: "answered"}
			}
		}
	}
	if res.Outcome.Value == "cant_decide" {
		res.Outcome.Status = "cant_decide"
	}
	if m.Intent.OutcomeType == "value" {
		res.Outcome.Unit = m.Intent.OutputUnit
	}
	mark(9, "Compose Context package", 9, time.Now(), "ok", "Rules, facts and citations preserved")
	res.Total = time.Since(start)
	return res, nil
}
