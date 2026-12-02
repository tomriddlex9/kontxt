// Package policy evaluates the embedded, version-controlled OPA data-read policy.
package policy

import (
	"context"
	_ "embed"
	"errors"

	"contextstudio/orchestrator/internal/identity"
	"github.com/open-policy-agent/opa/v1/rego"
)

//go:embed access.rego
var source string

type Grant struct {
	DataProduct string   `json:"data_product"`
	Mode        string   `json:"mode"`
	Fields      []string `json:"fields"`
}
type Input struct {
	ContextID      string             `json:"context_id"`
	Principal      identity.Principal `json:"principal"`
	ContextDomains []string           `json:"context_domains"`
	ContextCallers []string           `json:"context_callers"`
	EmployeeID     string             `json:"employee_id"`
	Mode           string             `json:"mode"`
	DataProduct    string             `json:"data_product"`
	Fields         []string           `json:"fields"`
	Grants         []Grant            `json:"grants"`
}
type Authorizer struct{ query rego.PreparedEvalQuery }

func New() (*Authorizer, error) {
	query, err := rego.New(rego.Query("data.contextstudio.gateway.allow"), rego.Module("access.rego", source)).PrepareForEval(context.Background())
	if err != nil {
		return nil, err
	}
	return &Authorizer{query: query}, nil
}

func (a *Authorizer) Allow(ctx context.Context, input Input) (bool, error) {
	results, err := a.query.Eval(ctx, rego.EvalInput(input))
	if err != nil {
		return false, err
	}
	if len(results) != 1 || len(results[0].Expressions) != 1 {
		return false, errors.New("authorization policy returned no decision")
	}
	allowed, ok := results[0].Expressions[0].Value.(bool)
	if !ok {
		return false, errors.New("authorization policy must return Boolean")
	}
	return allowed, nil
}
