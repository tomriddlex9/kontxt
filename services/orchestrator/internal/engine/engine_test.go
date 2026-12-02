package engine_test

import (
	"context"
	"crypto/ed25519"
	"errors"
	"testing"
	"time"

	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/rules"
	"contextstudio/orchestrator/internal/testutil"
)

var owner = identity.Principal{Subject: "owner", EmployeeID: "E1042", Roles: []string{"context_owner"}, Domains: []string{"HR"}}

func setup(t testing.TB) (*engine.Engine, ed25519.PrivateKey) {
	t.Helper()
	pub, priv := testutil.Key(t)
	src, err := gateway.LoadDir("../../testdata")
	if err != nil {
		t.Fatal(err)
	}
	c, err := rules.NewCompiler()
	if err != nil {
		t.Fatal(err)
	}
	e := engine.New(gateway.New(time.Second, time.Minute, src...), c, pub)
	for _, name := range []string{"ctx_pl_elig", "ctx_wfa"} {
		if err := e.Load(testutil.Sign(t, testutil.Source(t, name), priv)); err != nil {
			t.Fatal(err)
		}
	}
	return e, priv
}

func request(emp string, days, abroad float64) engine.Request {
	return engine.Request{EmployeeID: emp, Mode: "test", Today: "2026-12-02", Inputs: map[string]any{"days": days, "start_date": "2026-12-14", "abroad_days": abroad, "destination": "Dubai"}}
}

func TestGoldenWFA(t *testing.T) {
	e, _ := setup(t)
	cases := 0
	for _, emp := range []string{"E1042", "E1107", "E1219", "E1301"} {
		for _, days := range []float64{1, 5, 18, 19} {
			for _, abroad := range []float64{1, 10, 18, 19} {
				want := "yes_with_conditions"
				if emp == "E1301" {
					want = "cant_decide"
				} else if emp == "E1107" || emp == "E1219" || days > 18 || abroad > 18 {
					want = "no"
				}
				t.Run(emp+"/"+time.Duration(days).String()+"/"+time.Duration(abroad).String(), func(t *testing.T) {
					res, err := e.Run(context.Background(), "ctx_wfa", request(emp, days, abroad), owner)
					if err != nil {
						t.Fatal(err)
					}
					if res.Outcome.Value != want {
						t.Fatalf("outcome %s want %s", res.Outcome.Value, want)
					}
					if len(res.Steps) != 9 || len(res.Citations) == 0 || res.RunID == "" || res.TraceID == "" {
						t.Fatal("package lost trace/citation identity")
					}
					if want == "cant_decide" && (len(res.Missing) != 1 || res.Missing[0].Owner != "IT Device team") {
						t.Fatalf("wrong missing fact: %+v", res.Missing)
					}
				})
				cases++
			}
		}
	}
	if cases < 60 {
		t.Fatal("insufficient golden cases")
	}
}

func TestLeaveBoundaryAndNotice(t *testing.T) {
	e, _ := setup(t)
	for _, c := range []struct {
		days       float64
		date, want string
	}{{18, "2026-12-14", "yes_with_conditions"}, {19, "2026-12-14", "no"}, {3, "2026-12-03", "no"}, {3, "2026-12-11", "no"}} {
		res, err := e.Run(context.Background(), "ctx_pl_elig", engine.Request{EmployeeID: "E1042", Mode: "test", Today: "2026-12-02", Inputs: map[string]any{"days": c.days, "start_date": c.date}}, owner)
		if err != nil {
			t.Fatal(err)
		}
		if res.Outcome.Value != c.want {
			t.Fatalf("%+v got %s", c, res.Outcome.Value)
		}
	}
}

func TestAuthorizationAndInputValidation(t *testing.T) {
	e, _ := setup(t)
	asker := identity.Principal{Subject: "asker", EmployeeID: "E1042", Roles: []string{"asker"}, Domains: []string{"HR"}}
	req := request("E1107", 5, 10)
	req.Mode = "live"
	req.Today = ""
	if _, err := e.Run(context.Background(), "ctx_wfa", req, asker); !errors.Is(err, engine.ErrForbidden) {
		t.Fatalf("cross employee accepted: %v", err)
	}
	req = request("E1042", 5, 10)
	if _, err := e.Run(context.Background(), "ctx_wfa", req, asker); !errors.Is(err, engine.ErrForbidden) {
		t.Fatal("asker ran test mode")
	}
	for _, input := range []any{-1.0, 0.0, 1.5, "five", 366.0} {
		r := request("E1042", 5, 10)
		r.Inputs["days"] = input
		if _, err := e.Run(context.Background(), "ctx_wfa", r, owner); err == nil {
			t.Fatalf("bad duration accepted: %v", input)
		}
	}
	req = request("E1042", 5, 10)
	req.Inputs["start_date"] = "2026-13-99"
	if _, err := e.Run(context.Background(), "ctx_wfa", req, owner); err == nil {
		t.Fatal("invalid date accepted")
	}
}

func TestImmutablePublishedVersion(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_wfa")
	m.Rules[0].CEL = "true"
	if err := e.Load(testutil.Sign(t, m, key)); err == nil {
		t.Fatal("live version changed")
	}
	m.Version = "1.4.0"
	if err := e.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	req := request("E1042", 5, 10)
	req.Version = "1.3.0"
	res, err := e.Run(context.Background(), "ctx_wfa", req, owner)
	if err != nil || res.Context.Version != "1.3.0" {
		t.Fatal("pin not respected")
	}
}

func TestUnsupportedSemanticsRejected(t *testing.T) {
	e, key := setup(t)
	for _, kind := range []string{"exception", "invented"} {
		m := testutil.Source(t, "ctx_wfa")
		m.Rules[0].Kind = kind
		if err := e.Load(testutil.Sign(t, m, key)); err == nil {
			t.Fatal("unknown rule semantics accepted")
		}
	}
	m := testutil.Source(t, "ctx_wfa")
	m.Chains = []manifest.Chain{{ContextID: "ctx_pl_elig", Version: "1.2.0", When: "true"}}
	if err := e.Load(testutil.Sign(t, m, key)); err == nil {
		t.Fatal("unsupported chain accepted")
	}
}

func TestConditionMissingIsExplicit(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_condition_missing"
	m.Conditions[0].When = "device.unknown == true"
	if err := e.Load(testutil.Sign(t, m, key)); err != nil {
		t.Fatal(err)
	}
	r := engine.Request{EmployeeID: "E1042", Mode: "test", Today: "2026-12-02", Inputs: map[string]any{"days": 5.0, "start_date": "2026-12-14"}}
	res, err := e.Run(context.Background(), m.ContextID, r, owner)
	if err != nil {
		t.Fatal(err)
	}
	if res.Outcome.Value != "cant_decide" {
		t.Fatal("missing condition ignored")
	}
}

func BenchmarkRun(b *testing.B) {
	e, _ := setup(b)
	req := request("E1042", 5, 10)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := e.Run(context.Background(), "ctx_wfa", req, owner); err != nil {
			b.Fatal(err)
		}
	}
}

func TestLoadedManifestDetachedFromCaller(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_immutable_alias"
	m = testutil.Sign(t, m, key)
	if err := e.Load(m); err != nil {
		t.Fatal(err)
	}
	m.Rules[0].CEL = "false"
	m.Governance.Callers[0] = "untrusted"
	m.Intent.InputSchema["properties"] = map[string]any{}
	res, err := e.Run(context.Background(), "ctx_immutable_alias", request("E1042", 5, 10), owner)
	if err != nil || res.Outcome.Value != "yes_with_conditions" {
		t.Fatal("caller mutated a loaded signed plan")
	}
}

func TestCanceledRequestDoesNotProduceBusinessOutcome(t *testing.T) {
	e, _ := setup(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if result, err := e.Run(ctx, "ctx_wfa", request("E1042", 5, 10), owner); !errors.Is(err, context.Canceled) || result != nil {
		t.Fatal("canceled request produced a business package")
	}
}

func TestPreconditionRuleExceptionPhasesRespectAuthoredOrderWithinPhase(t *testing.T) {
	e, key := setup(t)
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_phase_order"
	m.Rules = []manifest.Rule{
		{ID: "rule_b", KP: "kp_leave_001", KPVersion: "1.0", Page: 1, Text: "Rule B", Kind: "rule", CEL: "true"},
		{ID: "exception", KP: "kp_leave_001", KPVersion: "1.0", Page: 1, Text: "Explicit deny predicate", Kind: "exception", Effect: "deny", CEL: "false"},
		{ID: "pre_b", KP: "kp_leave_001", KPVersion: "1.0", Page: 1, Text: "Precondition B", Kind: "precondition", CEL: "true"},
		{ID: "rule_a", KP: "kp_leave_001", KPVersion: "1.0", Page: 1, Text: "Rule A", Kind: "rule", CEL: "true"},
		{ID: "pre_a", KP: "kp_leave_001", KPVersion: "1.0", Page: 1, Text: "Precondition A", Kind: "precondition", CEL: "true"},
	}
	m.Execution.Order = []string{"rule_a", "exception", "pre_a", "rule_b", "pre_b"}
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
	for i, want := range []string{"pre_a", "pre_b", "rule_a", "rule_b", "exception"} {
		if r.Rules[i].ID != want {
			t.Fatal("dependency phases or authored phase order changed", r.Rules)
		}
	}
}
