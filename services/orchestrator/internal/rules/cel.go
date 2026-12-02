//go:build !nocel

package rules

import (
	"fmt"
	"reflect"

	exprpb "google.golang.org/genproto/googleapis/api/expr/v1alpha1"

	"github.com/google/cel-go/cel"
	"github.com/google/cel-go/common/ast"
	"github.com/google/cel-go/ext"
)

type celCompiler struct{ env *cel.Env }

type celProgram struct {
	prg      cel.Program
	accesses []string
}

// NewCompiler returns the cel-go backed compiler.
func NewCompiler() (Compiler, error) {
	env, err := cel.NewEnv(
		cel.Variable("employee", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("leave", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("request", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("remote", cel.MapType(cel.StringType, cel.DynType)),
		cel.Variable("device", cel.MapType(cel.StringType, cel.DynType)),
		ext.Math(),
		// Source policies use min/max. Expand binary aliases into the pinned
		// official math library's checked numeric overloads, preserving numeric
		// types and its exact mixed int/uint/double comparison semantics.
		cel.Macros(cel.GlobalMacro("min", 2, mathAlias("math.@min")), cel.GlobalMacro("max", 2, mathAlias("math.@max"))),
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
	checked, err := cel.AstToCheckedExpr(ast)
	if err != nil {
		return nil, err
	}
	return &celProgram{prg: prg, accesses: expressionAccesses(checked.GetExpr())}, nil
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

func (p *celProgram) Accesses() []string { return append([]string(nil), p.accesses...) }

// Walk the checked CEL AST, never expression text: literals cannot impersonate
// field access, while whole-map and dynamic-index reads remain conservative.
func expressionAccesses(root *exprpb.Expr) []string {
	out := []string{}
	var path func(*exprpb.Expr) (string, bool)
	path = func(e *exprpb.Expr) (string, bool) {
		if x := e.GetIdentExpr(); x != nil {
			return x.Name, true
		}
		if x := e.GetSelectExpr(); x != nil {
			base, ok := path(x.Operand)
			return base + "." + x.Field, ok
		}
		if x := e.GetCallExpr(); x != nil && x.Function == "_[_]" && len(x.Args) == 2 {
			if c := x.Args[1].GetConstExpr(); c != nil {
				if _, ok := c.ConstantKind.(*exprpb.Constant_StringValue); ok {
					base, ok := path(x.Args[0])
					return base + "." + c.GetStringValue(), ok
				}
			}
		}
		return "", false
	}
	var walk func(*exprpb.Expr)
	walk = func(e *exprpb.Expr) {
		if e == nil {
			return
		}
		if p, ok := path(e); ok {
			out = append(out, p)
			return
		}
		if x := e.GetCallExpr(); x != nil {
			walk(x.Target)
			for _, a := range x.Args {
				walk(a)
			}
		}
		if x := e.GetSelectExpr(); x != nil {
			walk(x.Operand)
		}
		if x := e.GetListExpr(); x != nil {
			for _, a := range x.Elements {
				walk(a)
			}
		}
		if x := e.GetStructExpr(); x != nil {
			for _, a := range x.Entries {
				walk(a.GetMapKey())
				walk(a.Value)
			}
		}
		if x := e.GetComprehensionExpr(); x != nil {
			walk(x.IterRange)
			walk(x.AccuInit)
			walk(x.LoopCondition)
			walk(x.LoopStep)
			walk(x.Result)
		}
	}
	walk(root)
	return out
}

func mathAlias(function string) cel.MacroFactory {
	return func(factory cel.MacroExprFactory, _ ast.Expr, args []ast.Expr) (ast.Expr, *cel.Error) {
		return factory.NewCall(function, args...), nil
	}
}
