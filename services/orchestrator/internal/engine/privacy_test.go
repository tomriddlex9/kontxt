//go:build !nocel

package engine_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/rules"
	"contextstudio/orchestrator/internal/testutil"
)

func TestSensitiveFactsAndQuestionInputsRedactAfterEvaluation(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_sensitive"
	for i := range m.Bindings {
		m.Bindings[i].PII = true
	}
	if err := e.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	req := request("E1042", 5, 10)
	delete(req.Inputs, "abroad_days")
	delete(req.Inputs, "destination")
	r, err := e.Run(context.Background(), m.ContextID, req, owner)
	if err != nil {
		t.Fatal(err)
	}
	if r.Outcome.Value != "yes_with_conditions" {
		t.Fatal("masking changed evaluation", r.Outcome)
	}
	for _, f := range r.Facts {
		if f.Value != "[redacted]" {
			t.Fatal("raw sensitive fact escaped", f.Term)
		}
	}
	if !r.SensitiveInputs || r.Inputs["days"] != "[redacted]" || req.Inputs["days"] != 5.0 {
		t.Fatal("question input was not detached and redacted")
	}
}

func TestSensitiveOutputUsesAST(t *testing.T) {
	for _, c := range []struct {
		expr    string
		blocked bool
	}{{"request.days", true}, {"request['days']", true}, {"request['da' + 'ys']", true}, {"size(request)", true}, {"request.values().size()", true}, {"'request.days'", false}, {"request.start_date", false}} {
		t.Run(c.expr, func(t *testing.T) {
			e, key := setup(t)
			m := testutil.Source(t, "ctx_pl_elig")
			m.ContextID = "ctx_privacy"
			m.Intent.OutcomeType = "classification"
			m.Intent.OutputExpr = c.expr
			for i := range m.Bindings {
				if m.Bindings[i].Var == "request.days" {
					m.Bindings[i].PII = true
				}
			}
			err := e.Load(testutil.Sign(t, m, key))
			if c.blocked {
				if err == nil {
					t.Fatal("sensitive expression accepted")
				}
				if c.expr != "request.values().size()" && !errors.Is(err, engine.ErrSensitiveOutput) {
					t.Fatal(err)
				}
			} else if err != nil {
				t.Fatal(err)
			}
		})
	}
}

type failingSource struct{}

func (failingSource) ID() string { return "device" }
func (failingSource) Fetch(context.Context, string) (map[string]any, error) {
	return nil, errors.New("private connector diagnostic")
}

func TestSourceFailureIsErrorAndMissingFactIsNotOutage(t *testing.T) {
	pub, key := testutil.Key(t)
	sources, _ := gateway.LoadDir("../../testdata")
	for i, s := range sources {
		if s.ID() == "device" {
			sources[i] = failingSource{}
		}
	}
	c, _ := rules.NewCompiler()
	e := engine.New(gateway.New(time.Second, time.Minute, sources...), c, pub)
	m := testutil.Source(t, "ctx_wfa")
	if err := e.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	r, err := e.Run(context.Background(), m.ContextID, request("E1042", 5, 10), owner)
	if err != nil {
		t.Fatal(err)
	}
	if r.Steps[4].Status != "error" || r.Outcome.Value != "cant_decide" {
		t.Fatal("connector failure not classified", r.Steps[4], r.Outcome)
	}
	normal, _ := setup(t)
	r, err = normal.Run(context.Background(), m.ContextID, request("E1301", 5, 10), owner)
	if err != nil || r.Steps[4].Status == "error" || r.Outcome.Value != "cant_decide" {
		t.Fatal("missing fixture became source outage", err)
	}
}
