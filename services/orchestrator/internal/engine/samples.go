package engine

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/policy"
	"go.opentelemetry.io/otel"
)

var (
	ErrSampleInput = errors.New("mapping sample requires a normalized binding, real editor and explicit test field access")
	sampleField    = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
	sampleDerived  = regexp.MustCompile(`^(days_since|working_days_until)\(([a-z][a-z0-9_]*)\.([a-z][a-z0-9_]*)\)$`)
)

// SampleBinding is a control-plane test-data read, not a policy execution. It
// shares the gateway and binder, without manufacturing a Manifest or outcome.
func (e *Engine) SampleBinding(ctx context.Context, request contracts.MappingSampleExecution) (contracts.MappingSampleValue, error) {
	ctx, span := otel.Tracer("contextstudio/orchestrator").Start(ctx, "mapping.sample")
	defer span.End()
	result := contracts.MappingSampleValue{Value: json.RawMessage("null")}
	if request.Domain != "HR" && request.Domain != "IT" && request.Domain != "Finance" {
		return result, ErrSampleInput
	}
	domains := []string{}
	for _, domain := range request.Actor.Domains {
		if domain != "HR" && domain != "IT" && domain != "Finance" {
			return result, ErrSampleInput
		}
		domains = append(domains, string(domain))
	}
	principal := identity.Principal{Subject: request.Actor.Id, EmployeeID: request.Actor.EmployeeId, Roles: request.Actor.Roles, Domains: domains, CallerKind: "user"}
	if principal.Subject == "" || !principal.HasRole("context_owner", "reviewer", "admin", "domain_admin") || !principal.HasDomain(string(request.Domain)) || !principal.CanUseEmployee(request.EmployeeId) {
		return result, ErrForbidden
	}
	if request.EmployeeId == "" || len(request.EmployeeId) > 100 || request.Binding.Var != "request.sample" || request.Binding.Fact == "" {
		return result, ErrSampleInput
	}
	raw, _ := json.Marshal(request.Binding)
	var binding manifest.Binding
	if json.Unmarshal(raw, &binding) != nil {
		return result, ErrSampleInput
	}
	grants := []policy.Grant{}
	for _, access := range request.Access {
		if access.Mode != "test" {
			return result, ErrForbidden
		}
		grants = append(grants, policy.Grant{DataProduct: access.DataProduct, Mode: "test", Fields: access.Fields})
	}
	inputs := map[string]any{}
	var supplied any
	if len(request.Input) > 0 {
		if json.Unmarshal(request.Input, &supplied) != nil {
			return result, ErrSampleInput
		}
	}
	source, field := "", ""
	switch binding.Source {
	case "question":
		if !sampleField.MatchString(binding.Field) {
			return result, ErrSampleInput
		}
		inputs[binding.Field] = supplied
		result.Source = "question." + binding.Field
	case "derived":
		match := sampleDerived.FindStringSubmatch(binding.Expr)
		if match == nil {
			return result, ErrSampleInput
		}
		source, field = match[2], match[3]
		result.Source = binding.Expr
		if source == "request" {
			inputs[field] = supplied
			source = ""
		}
	default:
		source, field = binding.Source, binding.Field
		if !sampleField.MatchString(source) || !sampleField.MatchString(field) {
			return result, ErrSampleInput
		}
		result.Source = source + "." + field
	}
	results := []gateway.Result{}
	if source != "" {
		results = e.gw.FetchAll(ctx, []string{source}, gateway.Request{ContextID: "mapping_sample", Principal: principal, EmployeeID: request.EmployeeId, Mode: "test", Fields: map[string][]string{source: {field}}, ContextDomains: []string{string(request.Domain)}, ContextCallers: []string{"context_owner", "reviewer", "admin", "domain_admin"}, Grants: grants, ExplicitAccess: true})
		for _, fetch := range results {
			if errors.Is(fetch.Err, gateway.ErrForbidden) {
				return result, ErrForbidden
			}
			if fetch.Err != nil {
				result.Reason = "source_unavailable"
				return result, nil
			}
		}
	}
	if err := ctx.Err(); err != nil {
		return result, err
	}
	_, missing, facts := bindBindings([]manifest.Binding{binding}, results, Request{Inputs: inputs}, e.clock().UTC().Format("2006-01-02"), e.clock())
	if len(missing) > 0 || len(facts) == 0 {
		result.Reason = "missing"
		if binding.Source == "derived" && len(results) > 0 && results[0].Data[field] != nil {
			result.Reason = "invalid_input"
		}
		if source == "" && supplied != nil {
			result.Reason = "invalid_input"
		}
		return result, nil
	}
	fact := facts[0]
	result.Source = fact.Source
	result.Available = true
	result.Masked = binding.PII
	result.AsOf = fact.AsOf
	result.Cached = fact.Cached
	result.Value, _ = json.Marshal(fact.Value)
	return result, nil
}
