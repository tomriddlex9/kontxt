package engine

import (
	"context"
	"fmt"

	"contextstudio/orchestrator/internal/rules"
)

// Exceptions are approved predicates, never inferred interpretations of text.
// Ordinary false results remain visible even when an explicit allow overrides
// them. Missing facts remain unknown, and any explicit deny dominates allows.
func evaluateRules(ctx context.Context, p *Plan, vars rules.Vars, result *Result) (bool, error) {
	order := []int{}
	// The signed order is preserved within each dependency phase. Preconditions
	// must run before ordinary rules, and explicit exceptions run last.
	for _, kind := range []string{"precondition", "rule", "exception"} {
		for _, i := range p.order {
			if p.M.Rules[i].Kind == kind {
				order = append(order, i)
			}
		}
	}
	failures := map[string]bool{}
	indexes := map[string]int{}
	denied := false
	for _, i := range order {
		if err := ctx.Err(); err != nil {
			return false, err
		}
		r := p.M.Rules[i]
		met, err := p.programs[i].Eval(vars)
		status := "met"
		if err != nil {
			if !rules.IsMissing(err) {
				return false, fmt.Errorf("rule %s evaluation failed", r.ID)
			}
			status = "missing"
			if len(result.Missing) == 0 {
				result.Missing = append(result.Missing, Missing{r.Text, "Context owner"})
			}
		} else if r.Kind == "exception" {
			if !met {
				status = "not_applicable"
			} else {
				status = "applied"
				if r.Effect == "deny" {
					denied = true
				} else {
					for _, target := range r.Overrides {
						index, known := indexes[target]
						if known && result.Rules[index].Status == "not_met" {
							delete(failures, target)
							result.Rules[index].OverriddenBy = append(result.Rules[index].OverriddenBy, r.ID)
						}
					}
				}
			}
		} else if !met {
			status = "not_met"
			failures[r.ID] = true
			if r.OnFail == "cant_decide" {
				result.Missing = append(result.Missing, Missing{r.Text, "Context owner"})
			}
		}
		indexes[r.ID] = len(result.Rules)
		result.Rules = append(result.Rules, RuleResult{ID: r.ID, KP: r.KP, KPVersion: r.KPVersion, Text: r.Text, Page: r.Page, Status: status, SourceRuleID: r.SourceRuleID, Kind: r.Kind, Effect: r.Effect})
		result.Citations = appendCitation(result.Citations, Citation{r.KP, r.KPVersion, r.Page})
	}
	return denied || len(failures) > 0, nil
}
