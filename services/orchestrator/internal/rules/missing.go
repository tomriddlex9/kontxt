package rules

import (
	"errors"
	"strings"
)

// MissingError means a fact the rule needs is absent. The engine turns it
// into "Can't decide" instead of guessing.
type MissingError struct{ Path string }

func (e *MissingError) Error() string { return "missing data: " + e.Path }

// IsMissing reports whether err means missing data, for either evaluator.
func IsMissing(err error) bool {
	var m *MissingError
	if errors.As(err, &m) {
		return true
	}
	// cel-go reports absent map keys as "no such key".
	return err != nil && strings.Contains(err.Error(), "no such key")
}
