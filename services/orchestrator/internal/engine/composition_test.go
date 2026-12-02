package engine_test

import (
	"context"
	"testing"
	"time"

	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/rules"
	"contextstudio/orchestrator/internal/testutil"
)

func TestPinnedChains(t *testing.T) {
	e, key := setup(t)
	parent := testutil.Source(t, "ctx_wfa")
	parent.ContextID = "ctx_chained"
	parent.Chains = []manifest.Chain{{When: "request.days > 0", ContextID: "ctx_pl_elig", Version: "1.2.0"}}
	if err := e.Load(testutil.Sign(t, parent, key)); err != nil {
		t.Fatal(err)
	}
	result, err := e.Run(context.Background(), parent.ContextID, request("E1042", 5, 10), owner)
	if err != nil {
		t.Fatal(err)
	}
	if result.Outcome.Value != "yes_with_conditions" || len(result.Rules) != 9 {
		t.Fatalf("child not merged: %+v", result)
	}
	if result.Steps[7].Status != "ok" {
		t.Fatal("chain step missing")
	}
	child := testutil.Source(t, "ctx_pl_elig")
	child.Version = "1.3.0"
	child.Rules[0].CEL = "false"
	if err := e.Load(testutil.Sign(t, child, key)); err != nil {
		t.Fatal(err)
	}
	result, err = e.Run(context.Background(), parent.ContextID, request("E1042", 5, 10), owner)
	if err != nil || result.Outcome.Value != "yes_with_conditions" {
		t.Fatal("child latest version silently changed pin")
	}
	parent.ContextID = "ctx_chained_no"
	parent.Chains[0].Version = "1.3.0"
	if err := e.Load(testutil.Sign(t, parent, key)); err != nil {
		t.Fatal(err)
	}
	result, err = e.Run(context.Background(), parent.ContextID, request("E1042", 5, 10), owner)
	if err != nil || result.Outcome.Value != "no" || len(result.Conditions) > 0 {
		t.Fatal("child no not folded")
	}
	parent.ContextID = "ctx_child_missing"
	parent.Chains[0].Version = "9.9.9"
	if err := e.Load(testutil.Sign(t, parent, key)); err != nil {
		t.Fatal(err)
	}
	result, err = e.Run(context.Background(), parent.ContextID, request("E1042", 5, 10), owner)
	if err != nil || result.Outcome.Value != "cant_decide" || len(result.Missing) == 0 {
		t.Fatal("missing child guessed")
	}
}

func TestChainCycleAndDepth(t *testing.T) {
	e, key := setup(t)
	for i, id := range []string{"ctx_chain_a", "ctx_chain_b", "ctx_chain_c"} {
		m := testutil.Source(t, "ctx_pl_elig")
		m.ContextID = id
		target := []string{"ctx_chain_b", "ctx_chain_c", "ctx_pl_elig"}[i]
		m.Chains = []manifest.Chain{{When: "true", ContextID: target, Version: "1.2.0"}}
		err := e.Load(testutil.Sign(t, m, key))
		if i < 2 && err != nil {
			t.Fatal(err)
		}
		if i == 2 && err == nil {
			t.Fatal("depth 3 accepted")
		}
	}
	m := testutil.Source(t, "ctx_pl_elig")
	m.ContextID = "ctx_self_cycle"
	m.Chains = []manifest.Chain{{When: "true", ContextID: m.ContextID, Version: m.Version}}
	if err := e.Load(testutil.Sign(t, m, key)); err == nil {
		t.Fatal("cycle accepted")
	}
}

type keyedSource struct {
	key    string
	record map[string]any
}

func (s keyedSource) ID() string                                            { return s.key }
func (s keyedSource) Fetch(context.Context, string) (map[string]any, error) { return s.record, nil }
func TestExplicitOneRecordJoin(t *testing.T) {
	for _, match := range []bool{true, false} {
		t.Run(map[bool]string{true: "matching", false: "no_link"}[match], func(t *testing.T) {
			pub, key := testutil.Key(t)
			deviceID := "E1042"
			if !match {
				deviceID = "different"
			}
			sources := []gateway.Source{keyedSource{"hris", map[string]any{"employee_id": "E1042", "date_of_joining": "2025-09-28", "employment_type": "Full-time"}}, keyedSource{"leave", map[string]any{"pl_balance": 18.0}}, keyedSource{"remote", map[string]any{"days_used": 12.0}}, keyedSource{"device", map[string]any{"assigned_to": deviceID, "vpn_enrolled": true}}}
			c, err := rules.NewCompiler()
			if err != nil {
				t.Fatal(err)
			}
			e := engine.New(gateway.New(time.Second, time.Minute, sources...), c, pub)
			m := testutil.Source(t, "ctx_wfa")
			m.Relationships = []manifest.Relationship{{Left: "hris.employee_id", Right: "device.assigned_to"}}
			if err = e.Load(testutil.Sign(t, m, key)); err != nil {
				t.Fatal(err)
			}
			result, err := e.Run(context.Background(), m.ContextID, request("E1042", 5, 10), owner)
			if err != nil {
				t.Fatal(err)
			}
			want := "yes_with_conditions"
			if !match {
				want = "cant_decide"
			}
			if result.Outcome.Value != want {
				t.Fatalf("got %+v want %s", result.Outcome, want)
			}
			if result.Steps[5].Status != map[bool]string{true: "ok", false: "warn"}[match] {
				t.Fatal("join trace does not reflect link success", result.Steps[5])
			}
		})
	}
}

func TestFalseBooleanIsNotMissing(t *testing.T) {
	pub, key := testutil.Key(t)
	src, err := gateway.LoadDir("../../testdata")
	if err != nil {
		t.Fatal(err)
	}
	src = append(src, keyedSource{"device", map[string]any{"vpn_enrolled": false}})
	c, _ := rules.NewCompiler()
	e := engine.New(gateway.New(time.Second, time.Minute, src...), c, pub)
	m := testutil.Sign(t, testutil.Source(t, "ctx_wfa"), key)
	if err = e.Load(m); err != nil {
		t.Fatal(err)
	}
	result, err := e.Run(context.Background(), m.ContextID, request("E1042", 5, 10), owner)
	if err != nil || result.Outcome.Value != "no" || len(result.Missing) != 0 {
		t.Fatal("false Boolean treated as missing")
	}
}
