package manifest

import (
	"bytes"
	"encoding/json"
)

// MarshalJSON preserves optional fields exactly as the publisher signed them.
// It only reuses the original wire document while domain semantics are unchanged;
// modifying a rule or governance value therefore cannot hide behind old bytes.
func (m Manifest) MarshalJSON() ([]byte, error) {
	type plain Manifest
	typed, err := json.Marshal(plain(m))
	if err != nil {
		return nil, err
	}
	current, err := canonicalBodyBytes(typed)
	if err != nil {
		return nil, err
	}
	if m.wire == nil || !bytes.Equal(current, m.snapshot) {
		return typed, nil
	}
	wire := make(map[string]json.RawMessage, len(m.wire)+2)
	for k, v := range m.wire {
		wire[k] = v
	}
	wire["manifest_hash"], _ = json.Marshal(m.Hash)
	wire["signature"], _ = json.Marshal(m.Signature)
	return json.Marshal(wire)
}

// ExplicitAccess distinguishes an empty (deny-all) grant list from an older
// local artifact that predates grants. An empty new grant must never regain the
// fixture compatibility allowance.
func (m Manifest) ExplicitAccess() bool {
	if m.wire != nil {
		var governance map[string]json.RawMessage
		if json.Unmarshal(m.wire["governance"], &governance) == nil {
			if _, exists := governance["access"]; exists {
				return true
			}
		}
	}
	return m.Governance.Access != nil
}
