package engine

import (
	"errors"
	"time"
)

var (
	ErrUnknownContext = errors.New("no permitted live context found")
	ErrForbidden      = errors.New("context access denied")
	ErrRetired        = errors.New("context is retired")
)

type Request struct {
	QuestionRead   bool           `json:"-"`
	QuestionReadMS float64        `json:"-"`
	EmployeeID     string         `json:"employee_id"`
	Inputs         map[string]any `json:"inputs"`
	Mode           string         `json:"mode,omitempty"`
	Version        string         `json:"version,omitempty"`
	Today          string         `json:"today,omitempty"`
}
type RuleResult struct {
	KPVersion    string   `json:"kp_version,omitempty"`
	SourceRuleID string   `json:"source_rule_id,omitempty"`
	OverriddenBy []string `json:"overridden_by,omitempty"`
	Kind         string   `json:"kind,omitempty"`
	Effect       string   `json:"effect,omitempty"`
	ID           string   `json:"id"`
	KP           string   `json:"kp"`
	Text         string   `json:"text"`
	Page         int      `json:"page"`
	Status       string   `json:"status"`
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
	Unit   string `json:"unit,omitempty"`
	Type   string `json:"type"`
	Value  any    `json:"value"`
	Status string `json:"status,omitempty"`
}
type Preview struct {
	ActorID    string `json:"actor_id"`
	SubjectID  string `json:"subject_id"`
	EmployeeID string `json:"employee_id"`
}
type Result struct {
	PrincipalGrantVersion int64          `json:"principal_grant_version,omitempty"`
	SensitiveInputs       bool           `json:"-"`
	Preview               *Preview       `json:"preview,omitempty"`
	CreatedAt             string         `json:"created_at,omitempty"`
	CallerID              string         `json:"caller_id,omitempty"`
	CallerKind            string         `json:"caller_kind,omitempty"`
	Mode                  string         `json:"mode,omitempty"`
	RunID                 string         `json:"run_id"`
	Context               ContextRef     `json:"context"`
	Outcome               Outcome        `json:"outcome"`
	Conditions            []Condition    `json:"conditions"`
	Rules                 []RuleResult   `json:"rules"`
	Facts                 []Fact         `json:"facts"`
	Missing               []Missing      `json:"missing"`
	Citations             []Citation     `json:"citations"`
	TraceID               string         `json:"trace_id"`
	Wording               string         `json:"wording,omitempty"`
	Steps                 []Step         `json:"steps"`
	Inputs                map[string]any `json:"inputs"`
	Total                 time.Duration  `json:"-"`
}
