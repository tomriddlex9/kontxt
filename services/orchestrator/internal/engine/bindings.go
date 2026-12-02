package engine

import (
	"reflect"
	"strings"
	"time"

	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/rules"
)

func requiredFields(m manifest.Manifest) map[string][]string {
	fields := map[string][]string{}
	for _, rel := range m.Relationships {
		for _, path := range []string{rel.Left, rel.Right} {
			source, field, _ := strings.Cut(path, ".")
			fields[source] = append(fields[source], field)
		}
	}
	for _, b := range m.Bindings {
		if b.Source == "question" {
			continue
		}
		if b.Source == "derived" {
			_, arg, ok := strings.Cut(b.Expr, "(")
			if !ok {
				continue
			}
			source, field, ok := strings.Cut(strings.TrimSuffix(arg, ")"), ".")
			if ok && source != "request" {
				fields[source] = append(fields[source], field)
			}
		} else {
			fields[b.Source] = append(fields[b.Source], b.Field)
		}
	}
	return fields
}

func bind(m manifest.Manifest, results []gateway.Result, req Request, today string, now time.Time) (rules.Vars, []Missing, []Fact) {
	return bindBindings(m.Bindings, results, req, today, now)
}

func bindBindings(bindings []manifest.Binding, results []gateway.Result, req Request, today string, now time.Time) (rules.Vars, []Missing, []Fact) {
	bySource := map[string]gateway.Result{}
	for _, r := range results {
		bySource[r.Source] = r
	}
	vars := rules.Vars{"employee": {}, "leave": {}, "request": {}, "remote": {}, "device": {}}
	missing := []Missing{}
	facts := []Fact{}
	for _, b := range bindings {
		var value any
		var source string
		asof := now
		cached := false
		switch b.Source {
		case "question":
			value = req.Inputs[b.Field]
			source = "question." + b.Field
		case "derived":
			value = derive(b.Expr, bySource, req, today)
			source = b.Expr
			for _, r := range results {
				if strings.Contains(b.Expr, r.Source+".") {
					asof = r.AsOf
					cached = r.Cached
				}
			}
		default:
			r := bySource[b.Source]
			value = r.Data[b.Field]
			source = b.Source + "." + b.Field
			asof = r.AsOf
			cached = r.Cached
		}
		if value == nil {
			owner := b.Owner
			if owner == "" {
				owner = "Context owner"
			}
			missing = append(missing, Missing{b.Fact, owner})
			continue
		}
		parts := strings.SplitN(b.Var, ".", 2)
		vars[parts[0]][parts[1]] = value
		display := value
		if b.PII {
			display = "[redacted]"
		}
		facts = append(facts, Fact{b.Fact, display, b.Unit, source, asof.UTC().Format(time.RFC3339), cached})
	}
	return vars, missing, facts
}

func derive(expr string, bySource map[string]gateway.Result, req Request, today string) any {
	fn, arg, ok := strings.Cut(expr, "(")
	if !ok || !strings.HasSuffix(arg, ")") {
		return nil
	}
	source, field, ok := strings.Cut(strings.TrimSuffix(arg, ")"), ".")
	if !ok {
		return nil
	}
	var raw any
	if source == "request" {
		raw = req.Inputs[field]
	} else {
		raw = bySource[source].Data[field]
	}
	s, ok := raw.(string)
	if !ok {
		return nil
	}
	d, err := time.Parse("2006-01-02", s)
	if err != nil {
		return nil
	}
	t, err := time.Parse("2006-01-02", today)
	if err != nil {
		return nil
	}
	switch fn {
	case "days_since":
		return float64(int(t.Sub(d).Hours() / 24))
	case "working_days_until":
		if d.Sub(t) > 366*24*time.Hour {
			return nil
		}
		n := 0
		for x := t.AddDate(0, 0, 1); x.Before(d); x = x.AddDate(0, 0, 1) {
			if x.Weekday() != time.Saturday && x.Weekday() != time.Sunday {
				n++
			}
		}
		return float64(n)
	}
	return nil
}

func joinRecords(m manifest.Manifest, results []gateway.Result) ([]gateway.Result, []Missing) {
	out := append([]gateway.Result(nil), results...)
	indexes := map[string]int{}
	for i, r := range out {
		indexes[r.Source] = i
	}
	missing := []Missing{}
	for _, rel := range m.Relationships {
		ls, lf, _ := strings.Cut(rel.Left, ".")
		rs, rf, _ := strings.Cut(rel.Right, ".")
		li, lok := indexes[ls]
		ri, rok := indexes[rs]
		if !lok || !rok || out[li].Data[lf] == nil || out[ri].Data[rf] == nil || !reflect.DeepEqual(out[li].Data[lf], out[ri].Data[rf]) {
			owner := "Data owner"
			for _, b := range m.Bindings {
				if b.Source == rs && b.Owner != "" {
					owner = b.Owner
					break
				}
			}
			missing = append(missing, Missing{"Cannot link " + rel.Left + " to " + rel.Right, owner})
			if rok {
				out[ri].Data = map[string]any{}
			}
		}
	}
	return out, missing
}
