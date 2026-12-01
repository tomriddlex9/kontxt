package engine

import (
	"errors"
	"time"
)

var ErrUnknownContext = errors.New("no permitted live context found")
var ErrForbidden = errors.New("context access denied")

type Request struct {
	EmployeeID string         `json:"employee_id"`
	Inputs     map[string]any `json:"inputs"`
	Mode       string         `json:"mode,omitempty"`
	Version    string         `json:"version,omitempty"`
	Today      string         `json:"today,omitempty"`
}
type RuleResult struct {
	ID     string `json:"id"`
	KP     string `json:"kp"`
	Text   string `json:"text"`
	Page   int    `json:"page"`
	Status string `json:"status"`
}
type Step struct {
	N      int     `json:"n"`
	Label  string  `json:"label"`
	Req    int     `json:"req"`
	Ms     float64 `json:"ms"`
	Status string  `json:"status"`
	Detail string  `json:"detail"`
}
type Condition struct {
	Text   string `json:"text"`
	Source string `json:"source"`
}
type Missing struct {
	Fact  string `json:"fact"`
	Owner string `json:"owner"`
}
type Fact struct {
	Term   string `json:"term"`
	Value  any    `json:"value"`
	Unit   string `json:"unit,omitempty"`
	Source string `json:"source"`
	AsOf   string `json:"as_of"`
	Cached bool   `json:"cached"`
}
type Citation struct {
	KP      string `json:"kp"`
	Version string `json:"version"`
	Page    int    `json:"page"`
}
type ContextRef struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Version string `json:"version"`
}
type Outcome struct {
	Type   string `json:"type"`
	Value  any    `json:"value"`
	Status string `json:"status,omitempty"`
}
type Result struct {
	RunID      string         `json:"run_id"`
	Context    ContextRef     `json:"context"`
	Outcome    Outcome        `json:"outcome"`
	Conditions []Condition    `json:"conditions"`
	Rules      []RuleResult   `json:"rules"`
	Facts      []Fact         `json:"facts"`
	Missing    []Missing      `json:"missing"`
	Citations  []Citation     `json:"citations"`
	TraceID    string         `json:"trace_id"`
	Wording    string         `json:"wording,omitempty"`
	Steps      []Step         `json:"steps"`
	Inputs     map[string]any `json:"inputs"`
	Total      time.Duration  `json:"-"`
}
