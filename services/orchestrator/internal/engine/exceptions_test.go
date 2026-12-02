package engine_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
)

func TestExplicitExceptionSemantics(t *testing.T) {
	for _, c := range []struct {
		name              string
		failIDs           []string
		predicate, effect string
		overrides         []string
		deny              bool
		want, status      string
	}{{"allow-target", []string{"R7"}, "true", "allow", []string{"R7"}, false, "yes", "applied"}, {"selective-only", []string{"R5", "R7"}, "true", "allow", []string{"R7"}, false, "no", "applied"}, {"unmet", []string{"R7"}, "false", "allow", []string{"R7"}, false, "no", "not_applicable"}, {"deny", nil, "true", "deny", nil, false, "no", "applied"}, {"deny-dominates", []string{"R7"}, "true", "allow", []string{"R7"}, true, "no", "applied"}, {"unknown-predicate", nil, "employee.unavailable == true", "deny", nil, false, "cant_decide", "missing"}} {
		t.Run(c.name, func(t *testing.T) {
			e, key := setup(t)
			m := testutil.Source(t, "ctx_pl_elig")
			m.ContextID = "ctx_exception_" + toolID(c.name)
			m.Conditions = []manifest.Condition{}
			for i, r := range m.Rules {
				for _, id := range c.failIDs {
					if r.ID == id {
						m.Rules[i].CEL = "false"
					}
				}
			}
			exception := manifest.Rule{ID: "E_R7", SourceRuleID: "R7", KP: "kp_7a1cfee662e4", KPVersion: "1.0", Page: 17, Text: "An explicitly approved exception predicate", Kind: "exception", CEL: c.predicate, Effect: c.effect, Overrides: c.overrides}
			m.Rules = append(m.Rules, exception)
			m.Execution.Order = append([]string{exception.ID}, m.Execution.Order...)
			if c.deny {
				m.Rules = append(m.Rules, manifest.Rule{ID: "E_deny", SourceRuleID: "R7", KP: exception.KP, KPVersion: exception.KPVersion, Page: 17, Text: "An explicit denial exception", Kind: "exception", CEL: "true", Effect: "deny"})
				m.Execution.Order = append(m.Execution.Order, "E_deny")
			}
			if err := e.Load(testutil.Sign(t, m, key)); err != nil {
				t.Fatal(err)
			}
			req := request("E1042", 5, 10)
			delete(req.Inputs, "abroad_days")
			delete(req.Inputs, "destination")
			result, err := e.Run(context.Background(), m.ContextID, req, owner)
			if err != nil {
				t.Fatal(err)
			}
			if result.Outcome.Value != c.want {
				t.Fatalf("got %#v want %s", result.Outcome.Value, c.want)
			}
			found := false
			for _, r := range result.Rules {
				if r.ID == "E_R7" {
					found = true
					if r.Status != c.status || r.Kind != "exception" || r.Effect != c.effect || r.SourceRuleID != "R7" {
						t.Fatalf("exception provenance lost: %+v", r)
					}
				}
				if r.ID == "R7" && len(c.failIDs) > 0 && c.effect == "allow" && c.predicate == "true" {
					if r.Status != "not_met" || len(r.OverriddenBy) != 1 || r.OverriddenBy[0] != "E_R7" {
						t.Fatal("overridden failure was rewritten or lost its exception link")
					}
				}
			}
			if !found {
				t.Fatal("exception rule absent")
			}
			if _, err = json.Marshal(result); err != nil {
				t.Fatal("exception package violated generated contract")
			}
		})
	}
}
func toolID(s string) string { return strings.ReplaceAll(s, "-", "_") }
func TestAllowCannotOverrideUnknownFacts(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_unknown_override"
	m.Rules[0].CEL = "employee.unknown_service >= 240"
	m.Rules = append(m.Rules, manifest.Rule{ID: "E_R5", SourceRuleID: "R5", KP: m.Rules[0].KP, KPVersion: m.Rules[0].KPVersion, Page: 16, Text: "Explicit service exception", Kind: "exception", CEL: "true", Effect: "allow", Overrides: []string{"R5"}})
	m.Execution.Order = append(m.Execution.Order, "E_R5")
	if err := e.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	req := request("E1042", 5, 10)
	delete(req.Inputs, "abroad_days")
	delete(req.Inputs, "destination")
	result, err := e.Run(context.Background(), m.ContextID, req, owner)
	if err != nil || result.Outcome.Value != "cant_decide" {
		t.Fatal("allow guessed a missing fact")
	}
	if result.Rules[0].Status != "missing" || len(result.Rules[0].OverriddenBy) != 0 {
		t.Fatal("unknown rule was labeled overridden")
	}
}

func TestInvalidExceptionContractsRejected(t *testing.T) {
	for _, c := range []struct {
		name      string
		effect    string
		overrides []string
		onFail    string
	}{{"implicit", "", nil, ""}, {"no-target", "allow", nil, ""}, {"unknown-target", "allow", []string{"unknown"}, ""}, {"exception-target", "allow", []string{"E_R7"}, ""}, {"on-fail-conflict", "deny", nil, "no"}} {
		t.Run(c.name, func(t *testing.T) {
			pub, key := testutil.Key(t)
			m := testutil.Source(t, "ctx_pl_elig")
			m.Rules = append(m.Rules, manifest.Rule{ID: "E_R7", SourceRuleID: "R7", KP: "kp_7a1cfee662e4", KPVersion: "1.0", Page: 17, Text: "Invalid exception fixture", Kind: "exception", CEL: "true", Effect: c.effect, Overrides: c.overrides, OnFail: c.onFail})
			m.Execution.Order = append(m.Execution.Order, "E_R7")
			if err := testutil.Sign(t, m, key).Verify(pub); err == nil {
				t.Fatal("ambiguous exception accepted")
			}
		})
	}
}
