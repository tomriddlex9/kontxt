//go:build !nocel

package engine_test

import (
	"context"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
	"testing"
)

func TestTypedOutputs(t *testing.T) {
	for _, c := range []struct {
		name, kind, expr string
		want             any
	}{{"amount", "value", "request.days * 45.0", 225.0}, {"route", "classification", "request.days > 3 ? 'manager_and_hr' : 'manager'", "manager_and_hr"}, {"docs", "checklist", "['manager approval', 'travel details']", nil}} {
		t.Run(c.name, func(t *testing.T) {
			e, key := setup(t)
			m := testutil.Source(t, "ctx_pl_elig")
			m.ContextID = "ctx_" + c.name
			m.Intent.OutcomeType = c.kind
			m.Intent.OutputExpr = c.expr
			m.Conditions = []manifest.Condition{}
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
			if result.Outcome.Status != "answered" {
				t.Fatalf("not answered: %+v", result.Outcome)
			}
			if c.kind == "checklist" {
				items, ok := result.Outcome.Value.([]string)
				if !ok || len(items) != 2 {
					t.Fatalf("bad checklist: %#v", result.Outcome.Value)
				}
			} else if result.Outcome.Value != c.want {
				t.Fatalf("got %#v want %#v", result.Outcome.Value, c.want)
			}
			req.Inputs["days"] = 100.0
			result, err = e.Run(context.Background(), m.ContextID, req, owner)
			if err != nil || result.Outcome.Status != "not_applicable" || result.Outcome.Value != nil {
				t.Fatal("nonapplicable guard fabricated output")
			}
		})
	}
}
func TestTypedOutputMissing(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_missing_output"
	m.Intent.OutcomeType = "classification"
	m.Intent.OutputExpr = "device.unknown"
	if err := e.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	req := request("E1042", 5, 10)
	delete(req.Inputs, "abroad_days")
	delete(req.Inputs, "destination")
	result, err := e.Run(context.Background(), m.ContextID, req, owner)
	if err != nil || result.Outcome.Status != "cant_decide" || result.Outcome.Value != nil {
		t.Fatal("missing output guessed")
	}
}
