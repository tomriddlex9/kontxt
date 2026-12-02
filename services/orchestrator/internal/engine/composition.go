package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
)

func appendCitation(xs []Citation, c Citation) []Citation {
	for _, x := range xs {
		if x == c {
			return xs
		}
	}
	return append(xs, c)
}

func mergeChild(parent, child *Result) {
	if child.Outcome.Type != "eligibility" {
		parent.Missing = append(parent.Missing, Missing{"A chained Context must produce eligibility", "Context owner"})
		parent.Outcome.Value = "cant_decide"
		return
	}
	if child.Outcome.Value == "cant_decide" || len(child.Missing) > 0 {
		parent.Outcome.Value = "cant_decide"
	} else if child.Outcome.Value == "no" && parent.Outcome.Value != "cant_decide" {
		parent.Outcome.Value = "no"
	} else if child.Outcome.Value == "yes_with_conditions" && parent.Outcome.Value == "yes" {
		parent.Outcome.Value = "yes_with_conditions"
	}
	parent.Conditions = append(parent.Conditions, child.Conditions...)
	for _, r := range child.Rules {
		r.ID = child.Context.ID + "::" + r.ID
		r.OverriddenBy = append([]string(nil), r.OverriddenBy...)
		for i, id := range r.OverriddenBy {
			r.OverriddenBy[i] = child.Context.ID + "::" + id
		}
		parent.Rules = append(parent.Rules, r)
	}
	for _, f := range child.Facts {
		exists := false
		for i, own := range parent.Facts {
			if own.Term == f.Term && own.Source == f.Source {
				if f.Value == "[redacted]" {
					parent.Facts[i].Value = "[redacted]"
				}
				exists = true
			}
		}
		if !exists {
			parent.Facts = append(parent.Facts, f)
		}
	}
	for _, m := range child.Missing {
		exists := false
		for _, own := range parent.Missing {
			if own == m {
				exists = true
			}
		}
		if !exists {
			parent.Missing = append(parent.Missing, m)
		}
	}
	for _, c := range child.Citations {
		parent.Citations = appendCitation(parent.Citations, c)
	}
}

var ErrNumericPrecision = errors.New("numeric output cannot be represented exactly by the JSON/Protobuf number contract; use a supported numeric range")

func exactlyRepresentedInteger(value any) bool {
	original, err := json.Marshal(value)
	if err != nil {
		return false
	}
	source, ok := new(big.Rat).SetString(string(original))
	if !ok {
		return false
	}
	var f float64
	if json.Unmarshal(original, &f) != nil {
		return false
	}
	wire, err := json.Marshal(f)
	if err != nil {
		return false
	}
	roundtrip, ok := new(big.Rat).SetString(string(wire))
	return ok && source.Cmp(roundtrip) == 0
}

func normalizeOutput(kind string, value any) (any, error) {
	switch kind {
	case "value":
		switch value.(type) {
		case int, int64, uint, uint64:
			if !exactlyRepresentedInteger(value) {
				return nil, ErrNumericPrecision
			}
			return value, nil
		}
		if f, ok := number(value); ok && !math.IsInf(f, 0) && !math.IsNaN(f) {
			return f, nil
		}
	case "classification":
		if s, ok := value.(string); ok && len(s) <= 4096 {
			return s, nil
		}
	case "checklist":
		raw, err := json.Marshal(value)
		if err == nil {
			var items []string
			if json.Unmarshal(raw, &items) == nil && items != nil && len(items) <= 100 {
				return items, nil
			}
		}
	}
	return nil, fmt.Errorf("output expression returned an invalid %s value", kind)
}
