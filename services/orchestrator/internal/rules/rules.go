// Package rules compiles rule expressions once per Context Manifest version and
// evaluates them per request. Production builds use cel-go; build with
// -tags nocel for an offline evaluator covering the same expression subset.
package rules

// Vars holds the request's facts, grouped by prefix: employee, leave, request, remote, device.
type Vars map[string]map[string]any

// Program is a compiled rule.
type Program interface {
	Eval(v Vars) (bool, error)
	EvalValue(v Vars) (any, error)
	Accesses() []string
}

// Compiler turns an expression into a Program. Compile errors are caught at
// Manifest load time, never on the answer path.
type Compiler interface {
	Compile(expr string) (Program, error)
}
