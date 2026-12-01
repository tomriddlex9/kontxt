package engine

import (
	"encoding/json"
	"fmt"
	"math"
	"time"
)

func validateInputs(inputs map[string]any, schema map[string]any) error {
	properties, _ := schema["properties"].(map[string]any)
	required, _ := schema["required"].([]any)
	for _, key := range required {
		k, _ := key.(string)
		if _, ok := inputs[k]; !ok {
			return fmt.Errorf("missing required input %s", k)
		}
	}
	for key, v := range inputs {
		raw, ok := properties[key]
		if !ok {
			return fmt.Errorf("unknown input %s", key)
		}
		spec, _ := raw.(map[string]any)
		switch spec["type"] {
		case "number", "integer":
			f, ok := number(v)
			if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
				return fmt.Errorf("input %s must be numeric", key)
			}
			if spec["type"] == "integer" && f != math.Trunc(f) {
				return fmt.Errorf("input %s must be an integer", key)
			}
			if min, ok := number(spec["minimum"]); ok && f < min {
				return fmt.Errorf("input %s below minimum", key)
			}
			if max, ok := number(spec["maximum"]); ok && f > max {
				return fmt.Errorf("input %s above maximum", key)
			}
		case "string":
			s, ok := v.(string)
			if !ok || len(s) > 512 {
				return fmt.Errorf("input %s must be a short string", key)
			}
			if spec["format"] == "date" {
				if _, err := time.Parse("2006-01-02", s); err != nil {
					return fmt.Errorf("input %s must be YYYY-MM-DD", key)
				}
			}
		case "boolean":
			if _, ok := v.(bool); !ok {
				return fmt.Errorf("input %s must be boolean", key)
			}
		default:
			return fmt.Errorf("unsupported input type for %s", key)
		}
	}
	return nil
}
func number(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case json.Number:
		f, e := n.Float64()
		return f, e == nil
	}
	return 0, false
}
