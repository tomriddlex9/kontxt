//go:build !nocel

package rules

import (
	"fmt"
	"reflect"

	"github.com/google/cel-go/cel"
)

type celCompiler struct{ env *cel.Env }

type celProgram struct{ prg cel.Program }

// NewCompiler returns the cel-go backed compiler.
func NewCompiler() (Compiler, error) {
	env, err := cel.NewEnv(
		cel.Variable("employee", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("leave", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("request", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("remote", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("device", cel.MapType(cel.StringType, cel.DynType)),
		cel.CrossTypeNumericComparisons(true),
	)
	if err != nil {
		return nil, err
	}
	return &celCompiler{env: env}, nil
}

func (c *celCompiler) Compile(expr string) (Program, error) {
	ast, iss := c.env.Compile(expr)
	if iss != nil && iss.Err() != nil {
		return nil, iss.Err()
	}
	prg, err := c.env.Program(ast, cel.EvalOptions(cel.OptOptimize), cel.CostLimit(10000))
	if err != nil {
		return nil, err
	}
	return &celProgram{prg: prg}, nil
}

func (p *celProgram) EvalValue(v Vars) (any, error) {
	in := map[string]any{}
	for k, m := range v {
		in[k] = m
	}
	out, _, err := p.prg.Eval(in)
	if err != nil {
		return nil, err
	}
	value, err := out.ConvertToNative(reflect.TypeOf((*any)(nil)).Elem())
	if err != nil {
		return nil, err
	}
	return value, nil
}
func (p *celProgram) Eval(v Vars) (bool, error) {
	out, err := p.EvalValue(v)
	if err != nil {
		return false, err
	}
	b, ok := out.(bool)
	if !ok {
		return false, fmt.Errorf("rule returned %T, want bool", out)
	}
	return b, nil
}
