package httpapi

import (
	"encoding/json"
	"fmt"

	"contextstudio/orchestrator/internal/engine"
)

// This is a UTF-8 byte bound, not a model-independent exact token count.
// Reference WFA: 3049 bytes / 947 cl100k_base tokens before this projection.
const AgentPackageMaxBytes = 4096

type AgentBudgetError struct {
	RunID, ContextID, TraceID string
	Machine                   bool
}

func (e *AgentBudgetError) FullRunPath() string {
	if e.Machine {
		return "/v1/machine/runs/" + e.RunID
	}
	return "/contexts/" + e.ContextID + "/runs/" + e.RunID
}

func (e *AgentBudgetError) Error() string {
	return fmt.Sprintf("Agent package exceeds %d UTF-8 bytes. Full package saved as %s; authorized recovery path %s (history delivery may still be pending). Use :run for an unrestricted package.", AgentPackageMaxBytes, e.RunID, e.FullRunPath())
}

func projectAgentPackage(full *engine.Result) (*engine.Result, error) {
	projected := *full
	projected.Wording = ""
	projected.Steps = []engine.Step{}
	raw, err := json.Marshal(&projected)
	if err != nil {
		return nil, err
	}
	if len(raw) > AgentPackageMaxBytes {
		return nil, &AgentBudgetError{RunID: full.RunID, ContextID: full.Context.ID, TraceID: full.TraceID}
	}
	return &projected, nil
}
