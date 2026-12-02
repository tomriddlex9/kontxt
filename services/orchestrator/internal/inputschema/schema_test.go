package inputschema

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func document(t *testing.T, raw string) map[string]any {
	t.Helper()
	var d map[string]any
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestDraft202012ConstraintsAndLocalDefinitions(t *testing.T) {
	schema := document(t, `{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","$defs":{"code":{"type":"string","pattern":"^[A-Z]+$","minLength":2,"maxLength":4}},"properties":{"code":{"$ref":"#/$defs/code"},"city":{"enum":["Dubai","London"]},"kind":{"const":"leave"},"n":{"type":"integer","exclusiveMinimum":0,"exclusiveMaximum":10,"multipleOf":2},"days":{"type":"array","minItems":1,"maxItems":2,"uniqueItems":true,"items":{"type":"integer"}},"at":{"type":"string","format":"date"},"detail":{"type":["object","null"],"properties":{"approved":{"type":"boolean"}},"required":["approved"],"additionalProperties":false}},"required":["code","city","kind","n","days","at","detail"],"additionalProperties":false}`)
	v, err := Compile(schema)
	if err != nil {
		t.Fatal(err)
	}
	valid := document(t, `{"code":"AB","city":"Dubai","kind":"leave","n":2,"days":[1],"at":"2026-12-14","detail":{"approved":true}}`)
	if err = v.Validate(valid); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		field string
		value any
	}{{"code", "A"}, {"code", "ABCDE"}, {"code", "Ab"}, {"city", "Paris"}, {"kind", "different"}, {"n", 0}, {"n", 10}, {"n", 3}, {"n", 2.5}, {"days", []any{}}, {"days", []any{1, 1}}, {"days", []any{1, "two"}}, {"days", []any{1, 2, 3}}, {"at", "2026-13-99"}, {"detail", map[string]any{"approved": "yes"}}, {"unexpected", "private value"}} {
		bad := map[string]any{}
		for k, value := range valid {
			bad[k] = value
		}
		bad[c.field] = c.value
		if err = v.Validate(bad); !errors.Is(err, ErrInputs) {
			t.Fatalf("ignored %s constraint: %#v %v", c.field, c.value, err)
		}
		if strings.Contains(err.Error(), "private value") {
			t.Fatal("raw input in public error")
		}
	}
	valid["detail"] = nil
	if err = v.Validate(valid); err != nil {
		t.Fatal("nullable input rejected", err)
	}
	delete(valid, "code")
	if err = v.Validate(valid); err == nil {
		t.Fatal("required ignored")
	}
}

func TestCombinatorsAndUnevaluatedConstraints(t *testing.T) {
	v, err := Compile(document(t, `{"type":"object","$defs":{"choice":{"oneOf":[{"type":"string","const":"paid"},{"type":"integer","minimum":1}]}},"properties":{"choice":{"$ref":"#/$defs/choice"},"tags":{"type":"array","prefixItems":[{"const":"first"}],"items":{"type":"integer"},"contains":{"const":2},"minContains":1}},"required":["choice","tags"],"unevaluatedProperties":false}`))
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{`{"choice":"paid","tags":["first",2]}`, `{"choice":1,"tags":["first",2,3]}`} {
		if err = v.Validate(document(t, raw)); err != nil {
			t.Fatal(err)
		}
	}
	for _, raw := range []string{`{"choice":"unpaid","tags":["first",2]}`, `{"choice":"paid","tags":["other",2]}`, `{"choice":"paid","tags":["first",3]}`, `{"choice":1,"tags":["first",2],"extra":true}`} {
		if err = v.Validate(document(t, raw)); err == nil {
			t.Fatal("combinator/array/unevaluated constraint ignored", raw)
		}
	}
}

type spyTransport struct{ calls *atomic.Int32 }

func (s spyTransport) RoundTrip(*http.Request) (*http.Response, error) {
	s.calls.Add(1)
	return nil, errors.New("network must not be used")
}

func TestMalformedDraftAndExternalResourcesFailBeforeActivation(t *testing.T) {
	prior := http.DefaultTransport
	var calls atomic.Int32
	http.DefaultTransport = spyTransport{&calls}
	defer func() { http.DefaultTransport = prior }()
	local := filepath.Join(t.TempDir(), "schema.json")
	if err := os.WriteFile(local, []byte(`{"type":"object"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	schemas := []string{`{"$schema":"https://example.invalid/draft/2099/schema"}`, `{"$schema":"http://json-schema.org/draft-07/schema#"}`, `{"type":"not-a-json-type"}`, `{"type":"string","pattern":"["}`, `{"type":"object","required":true}`, `{"type":"string","minLength":-1}`, `{"type":"number","minimum":"zero"}`, `{"$ref":"http://169.254.169.254/latest/meta-data/"}`, `{"$ref":"https://example.invalid/schema.json"}`, `{"$ref":"other.schema.json"}`, `{"$ref":"file://` + local + `"}`, `{"$defs":{"node":{"$ref":"http://127.0.0.1:9/private"}},"$ref":"#/$defs/node"}`}
	for _, raw := range schemas {
		if _, err := Compile(document(t, raw)); !errors.Is(err, ErrSchema) {
			t.Fatalf("malformed or external schema accepted: %s %v", raw, err)
		}
	}
	if calls.Load() != 0 {
		t.Fatal("schema compiler performed network I/O")
	}
}
