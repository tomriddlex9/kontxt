package engine

import (
	"bytes"
	contracts "contextstudio/contracts"
	"encoding/json"
)

// MarshalJSON maps the internal evaluation result through the generated public
// DTO. Unknown runtime fields fail here rather than silently escaping the contract.
func (r Result) MarshalJSON() ([]byte, error) {
	type domainResult Result
	raw, err := json.Marshal(domainResult(r))
	if err != nil {
		return nil, err
	}
	var dto contracts.ContextPackage
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(&dto); err != nil {
		return nil, err
	}
	return json.Marshal(dto)
}
