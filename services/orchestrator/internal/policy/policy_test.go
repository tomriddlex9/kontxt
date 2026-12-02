package policy

import (
	"context"
	"testing"

	"contextstudio/orchestrator/internal/identity"
)

func TestOPAFieldAndIdentityPolicy(t *testing.T) {
	a, err := New()
	if err != nil {
		t.Fatal(err)
	}
	base := Input{Principal: identity.Principal{Subject: "u", EmployeeID: "E1", Roles: []string{"asker"}, Domains: []string{"Finance"}}, ContextDomains: []string{"Finance"}, ContextCallers: []string{"asker", "context_owner"}, EmployeeID: "E1", Mode: "live", DataProduct: "expenses", Fields: []string{"amount"}, Grants: []Grant{{DataProduct: "expenses", Mode: "live", Fields: []string{"amount"}}}}
	check := func(input Input, want bool) {
		t.Helper()
		allowed, err := a.Allow(context.Background(), input)
		if err != nil || allowed != want {
			t.Fatalf("OPA allowed=%v want=%v err=%v", allowed, want, err)
		}
	}
	check(base, true)
	for _, c := range []struct {
		name   string
		change func(*Input)
	}{{"wrong_domain", func(i *Input) { i.ContextDomains = []string{"HR"} }}, {"ungranted_field", func(i *Input) { i.Fields = []string{"bank_account"} }}, {"wrong_product", func(i *Input) { i.DataProduct = "payroll" }}, {"test_grant_not_live", func(i *Input) {
		i.Grants = []Grant{{DataProduct: "expenses", Mode: "test", Fields: []string{"amount"}}}
	}}, {"other_employee", func(i *Input) { i.EmployeeID = "E2" }}, {"test_subject_live", func(i *Input) { i.EmployeeID = "TEST_BOUNDARY"; i.Principal.Roles = []string{"context_owner"} }}, {"missing_role", func(i *Input) { i.Principal.Roles = []string{"policy_owner"} }}} {
		t.Run(c.name, func(t *testing.T) {
			input := base
			input.Principal = base.Principal
			c.change(&input)
			check(input, false)
		})
	}
	owner := base
	owner.Principal.Roles = []string{"context_owner"}
	owner.EmployeeID = "E2"
	check(owner, true)
	owner.Mode = "test"
	owner.EmployeeID = "TEST_BOUNDARY"
	owner.Grants = []Grant{{DataProduct: "expenses", Mode: "test", Fields: []string{"amount"}}}
	check(owner, true)
	owner.Principal.Roles = []string{"asker"}
	check(owner, false)
}
