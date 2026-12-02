//go:build nocel

package rules

import (
	"fmt"
	"strconv"
	"strings"
	"unicode"
)

// Offline evaluator for builds without cel-go. Supports the CEL subset the
// Manifests use: field access, numbers, 'strings', true/false, == != < <= > >=,
// + -, !, && || and parentheses.

type simpleCompiler struct{}

func NewCompiler() (Compiler, error) { return simpleCompiler{}, nil }

type node func(v Vars) (any, error)

type simpleProgram struct {
	root     node
	accesses []string
}

func (simpleCompiler) Compile(expr string) (Program, error) {
	p := &parser{toks: lex(expr)}
	n, err := p.or()
	if err != nil {
		return nil, err
	}
	if p.i != len(p.toks) {
		return nil, fmt.Errorf("unexpected %q", p.toks[p.i])
	}
	accesses := []string{}
	for _, tok := range p.toks {
		if strings.Contains(tok, ".") && !strings.HasPrefix(tok, "'") {
			accesses = append(accesses, tok)
		}
	}
	return simpleProgram{root: n, accesses: accesses}, nil
}

func (s simpleProgram) EvalValue(v Vars) (any, error) { return s.root(v) }
func (s simpleProgram) Eval(v Vars) (bool, error) {
	out, err := s.root(v)
	if err != nil {
		return false, err
	}
	b, ok := out.(bool)
	if !ok {
		return false, fmt.Errorf("rule returned %T, want bool", out)
	}
	return b, nil
}

func lex(s string) []string {
	var out []string
	for i := 0; i < len(s); {
		c := rune(s[i])
		switch {
		case unicode.IsSpace(c):
			i++
		case c == '\'':
			j := strings.IndexByte(s[i+1:], '\'')
			if j < 0 {
				j = len(s) - i - 1
			}
			out = append(out, s[i:i+j+2])
			i += j + 2
		case strings.ContainsRune("=!<>&|", c) && i+1 < len(s) && strings.ContainsRune("=&|", rune(s[i+1])):
			out = append(out, s[i:i+2])
			i += 2
		case strings.ContainsRune("()<>!+-", c):
			out = append(out, string(c))
			i++
		default:
			j := i
			for j < len(s) && (unicode.IsLetter(rune(s[j])) || unicode.IsDigit(rune(s[j])) || s[j] == '_' || s[j] == '.') {
				j++
			}
			if j == i {
				j = i + 1
			}
			out = append(out, s[i:j])
			i = j
		}
	}
	return out
}

type parser struct {
	toks []string
	i    int
}

func (p *parser) peek() string {
	if p.i < len(p.toks) {
		return p.toks[p.i]
	}
	return ""
}

func (p *parser) or() (node, error) {
	l, err := p.and()
	for err == nil && p.peek() == "||" {
		p.i++
		var r node
		if r, err = p.and(); err != nil {
			return nil, err
		}
		a, b := l, r
		l = func(v Vars) (any, error) {
			x, e := a(v)
			if e != nil {
				return nil, e
			}
			if x == true {
				return true, nil
			}
			return b(v)
		}
	}
	return l, err
}

func (p *parser) and() (node, error) {
	l, err := p.cmp()
	for err == nil && p.peek() == "&&" {
		p.i++
		var r node
		if r, err = p.cmp(); err != nil {
			return nil, err
		}
		a, b := l, r
		l = func(v Vars) (any, error) {
			x, e := a(v)
			if e != nil {
				return nil, e
			}
			if x != true {
				return false, nil
			}
			return b(v)
		}
	}
	return l, err
}

func (p *parser) cmp() (node, error) {
	l, err := p.add()
	if err != nil {
		return nil, err
	}
	op := p.peek()
	switch op {
	case "==", "!=", "<", "<=", ">", ">=":
		p.i++
		r, err := p.add()
		if err != nil {
			return nil, err
		}
		return func(v Vars) (any, error) {
			a, e := l(v)
			if e != nil {
				return nil, e
			}
			b, e := r(v)
			if e != nil {
				return nil, e
			}
			return compare(op, a, b)
		}, nil
	}
	return l, nil
}

func (p *parser) add() (node, error) {
	l, err := p.unary()
	for err == nil && (p.peek() == "+" || p.peek() == "-") {
		op := p.toks[p.i]
		p.i++
		var r node
		if r, err = p.unary(); err != nil {
			return nil, err
		}
		a, b := l, r
		l = func(v Vars) (any, error) {
			x, e := a(v)
			if e != nil {
				return nil, e
			}
			y, e := b(v)
			if e != nil {
				return nil, e
			}
			fx, ok1 := num(x)
			fy, ok2 := num(y)
			if !ok1 || !ok2 {
				return nil, fmt.Errorf("arithmetic on non-numbers")
			}
			if op == "+" {
				return fx + fy, nil
			}
			return fx - fy, nil
		}
	}
	return l, err
}

func (p *parser) unary() (node, error) {
	if p.peek() == "!" {
		p.i++
		n, err := p.unary()
		if err != nil {
			return nil, err
		}
		return func(v Vars) (any, error) {
			x, e := n(v)
			if e != nil {
				return nil, e
			}
			return x != true, nil
		}, nil
	}
	return p.primary()
}

func (p *parser) primary() (node, error) {
	t := p.peek()
	if t == "" {
		return nil, fmt.Errorf("unexpected end of expression")
	}
	p.i++
	switch {
	case t == "(":
		n, err := p.or()
		if err != nil {
			return nil, err
		}
		if p.peek() != ")" {
			return nil, fmt.Errorf("missing )")
		}
		p.i++
		return n, nil
	case t == "true" || t == "false":
		b := t == "true"
		return func(Vars) (any, error) { return b, nil }, nil
	case strings.HasPrefix(t, "'"):
		s := strings.Trim(t, "'")
		return func(Vars) (any, error) { return s, nil }, nil
	}
	if f, err := strconv.ParseFloat(t, 64); err == nil {
		return func(Vars) (any, error) { return f, nil }, nil
	}
	parts := strings.SplitN(t, ".", 2)
	if len(parts) != 2 {
		return nil, fmt.Errorf("unknown identifier %q", t)
	}
	return func(v Vars) (any, error) {
		m, ok := v[parts[0]]
		if !ok {
			return nil, &MissingError{Path: t}
		}
		x, ok := m[parts[1]]
		if !ok || x == nil {
			return nil, &MissingError{Path: t}
		}
		return x, nil
	}, nil
}

func num(x any) (float64, bool) {
	switch n := x.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	}
	return 0, false
}

func compare(op string, a, b any) (any, error) {
	if fa, ok := num(a); ok {
		fb, ok := num(b)
		if !ok {
			return nil, fmt.Errorf("cannot compare number with %T", b)
		}
		switch op {
		case "==":
			return fa == fb, nil
		case "!=":
			return fa != fb, nil
		case "<":
			return fa < fb, nil
		case "<=":
			return fa <= fb, nil
		case ">":
			return fa > fb, nil
		case ">=":
			return fa >= fb, nil
		}
	}
	switch op {
	case "==":
		return a == b, nil
	case "!=":
		return a != b, nil
	}
	return nil, fmt.Errorf("operator %s needs numbers", op)
}

func (s simpleProgram) Accesses() []string { return append([]string(nil), s.accesses...) }
