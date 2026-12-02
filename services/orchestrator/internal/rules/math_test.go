//go:build !nocel

package rules

import (
	"reflect"
	"testing"
)

func TestReviewedMinMaxAliasesUseCheckedOfficialNumericOverloads(t *testing.T) {
	c, err := NewCompiler()
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		expression string
		vars       Vars
		want       any
	}{{"min(leave.pl_balance, 60)", Vars{"leave": {"pl_balance": 18.}}, float64(18)}, {"max(leave.pl_balance, 60)", Vars{"leave": {"pl_balance": 18.}}, int64(60)}, {"min(9007199254740993,9007199254740992)", nil, int64(9007199254740992)}, {"max(9007199254740993,9007199254740992)", nil, int64(9007199254740993)}, {"min(-3,2.5)", nil, int64(-3)}, {"max(-3,2.5)", nil, float64(2.5)}, {"min(1u,2)", nil, uint64(1)}} {
		program, err := c.Compile(test.expression)
		if err != nil {
			t.Fatal(test.expression, err)
		}
		actual, err := program.EvalValue(test.vars)
		if err != nil || !reflect.DeepEqual(actual, test.want) {
			t.Fatalf("numeric alias changed value/type for %s: got %T %#v want %T %#v err=%v", test.expression, actual, actual, test.want, test.want, err)
		}
	}
	for _, expression := range []string{"min('18',60)", "max(true,1)", "min(1)", "max(1,2,3)"} {
		if _, err := c.Compile(expression); err == nil {
			t.Fatal("unchecked numeric source expression accepted", expression)
		}
	}
	for _, value := range []any{"18", false, nil} {
		program, err := c.Compile("min(leave.pl_balance,60)")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = program.EvalValue(Vars{"leave": {"pl_balance": value}}); err == nil {
			t.Fatal("nonnumeric dynamic fact coerced")
		}
	}
}
