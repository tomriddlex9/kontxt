//go:build !nocel

package engine_test

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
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
			raw, encodeErr := json.Marshal(result)
			if encodeErr != nil {
				t.Fatalf("generated output DTO could not encode: %v", encodeErr)
			}
			var encoded map[string]any
			if json.Unmarshal(raw, &encoded) != nil {
				t.Fatal("invalid output JSON")
			}
			wireOutcome := encoded["outcome"].(map[string]any)
			if c.kind == "checklist" {
				if _, ok := wireOutcome["value"].([]any); !ok {
					t.Fatal("checklist encoded as a nonarray")
				}
			} else if wireOutcome["value"] != c.want {
				t.Fatalf("typed output changed at boundary: %s", raw)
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

func TestAuthoredValueUnitSurvivesAllOutcomeStatuses(t *testing.T) {
	for _, c := range []struct{ name, guard, expr, status string }{{"answered", "true", "45.0", "answered"}, {"inapplicable", "false", "45.0", "not_applicable"}, {"missing", "true", "device.unknown", "cant_decide"}} {
		t.Run(c.name, func(t *testing.T) {
			e, key := setup(t)
			m := testutil.Source(t, "ctx_pl_elig")
			m.ContextID = "ctx_unit_" + c.name
			m.Intent.OutcomeType = "value"
			m.Intent.OutputExpr = c.expr
			m.Intent.OutputUnit = "USD"
			m.Conditions = []manifest.Condition{}
			for i := range m.Rules {
				m.Rules[i].CEL = "true"
			}
			m.Rules[0].CEL = c.guard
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
			if result.Outcome.Unit != "USD" || result.Outcome.Status != c.status {
				t.Fatalf("authored dimension lost: %+v", result.Outcome)
			}
			if raw, err := json.Marshal(result); err != nil || !bytes.Contains(raw, []byte(`"unit":"USD"`)) {
				t.Fatal("unit lost across generated document boundary")
			}
		})
	}
}

func TestInvalidUnitsRejectedWithoutGuessing(t *testing.T) {
	for _, unit := range []string{"<USD>", " USD", strings.Repeat("x", 33), "USD\n"} {
		pub, key := testutil.Key(t)
		m := testutil.Source(t, "ctx_pl_elig")
		m.Intent.OutcomeType = "value"
		m.Intent.OutputExpr = "45.0"
		m.Intent.OutputUnit = unit
		if testutil.Sign(t, m, key).Verify(pub) == nil {
			t.Fatalf("invalid unit accepted %q", unit)
		}
	}
	pub, key := testutil.Key(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.Intent.OutputUnit = "days"
	if testutil.Sign(t, m, key).Verify(pub) == nil {
		t.Fatal("unit accepted for eligibility")
	}
	for _, unit := range []string{"USD", "USD/day", "°C", "kg CO₂e"} {
		m := testutil.Source(t, "ctx_pl_elig")
		m.Intent.OutcomeType = "value"
		m.Intent.OutputExpr = "45.0"
		m.Intent.OutputUnit = unit
		if err := testutil.Sign(t, m, key).Verify(pub); err != nil {
			t.Fatalf("explicit unit rejected %q: %v", unit, err)
		}
	}
}
