// Package inputschema compiles authored JSON Schema once, with no external I/O.
// Uses the maintained Draft 2020-12 implementation rather than a keyword subset.
package inputschema

import (
	"bytes"
	"encoding/json"
	"errors"
	"sort"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

var (
	ErrSchema = errors.New("input_schema must be valid JSON Schema 2020-12; external resources are disabled")
	ErrInputs = errors.New("inputs do not match this Context's published schema; edit the understood inputs")
)

type denyExternal struct{}

func (denyExternal) Load(string) (any, error) {
	return nil, errors.New("external schema resources are disabled")
}

type Validator struct{ schema *jsonschema.Schema }

func Compile(document map[string]any) (*Validator, error) {
	if dialect, exists := document["$schema"]; exists && dialect != "https://json-schema.org/draft/2020-12/schema" && dialect != "https://json-schema.org/draft/2020-12/schema#" {
		return nil, ErrSchema
	}
	raw, err := json.Marshal(document)
	if err != nil {
		return nil, ErrSchema
	}
	normalized, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw))
	if err != nil {
		return nil, ErrSchema
	}
	compiler := jsonschema.NewCompiler()
	compiler.DefaultDraft(jsonschema.Draft2020)
	compiler.AssertFormat()
	compiler.UseLoader(denyExternal{})
	const resource = "https://context.invalid/input.schema.json"
	if err = compiler.AddResource(resource, normalized); err != nil {
		return nil, ErrSchema
	}
	schema, err := compiler.Compile(resource)
	if err != nil {
		return nil, ErrSchema
	}
	return &Validator{schema}, nil
}

func (v *Validator) Validate(inputs map[string]any) error {
	if inputs == nil {
		inputs = map[string]any{}
	}
	raw, err := json.Marshal(inputs)
	if err != nil {
		return ErrInputs
	}
	normalized, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw))
	if err != nil {
		return ErrInputs
	}
	if err = v.schema.Validate(normalized); err != nil {
		return ErrInputs
	}
	// Never return the library's detailed error: it can contain sensitive values,
	// enum candidates, or property names supplied by the caller.
	return nil
}

// Shape is reader/projection metadata from compiled, resolved schema nodes. It is
// never advertised as a replacement schema or used as a partial validator.
type Shape struct {
	Properties map[string]bool
	Required   map[string]bool
	Patterns   []jsonschema.Regexp
}

func (v *Validator) shape() Shape {
	shape := Shape{Properties: map[string]bool{}, Required: map[string]bool{}}
	seen := map[*jsonschema.Schema]bool{}
	var visit func(*jsonschema.Schema)
	addObjectKeys := func(value any) {
		if object, ok := value.(map[string]any); ok {
			for key := range object {
				shape.Properties[key] = true
			}
		}
	}
	visit = func(s *jsonschema.Schema) {
		if s == nil || seen[s] {
			return
		}
		seen[s] = true
		for key := range s.Properties {
			shape.Properties[key] = true
		}
		for _, key := range s.Required {
			shape.Required[key] = true
			shape.Properties[key] = true
		}
		for re := range s.PatternProperties {
			shape.Patterns = append(shape.Patterns, re)
		}
		if s.Const != nil {
			addObjectKeys(*s.Const)
		}
		if s.Enum != nil {
			for _, value := range s.Enum.Values {
				addObjectKeys(value)
			}
		}
		visit(s.Ref)
		visit(s.RecursiveRef)
		if s.DynamicRef != nil {
			visit(s.DynamicRef.Ref)
		}
		for _, schemas := range [][]*jsonschema.Schema{s.AllOf, s.AnyOf, s.OneOf} {
			for _, child := range schemas {
				visit(child)
			}
		}
		visit(s.If)
		visit(s.Then)
		visit(s.Else)
		for _, child := range s.DependentSchemas {
			visit(child)
		}
		for key, names := range s.DependentRequired {
			shape.Properties[key] = true
			for _, name := range names {
				shape.Properties[name] = true
			}
		}
	}
	visit(v.schema)
	return shape
}

func (v *Validator) ReaderShape() map[string]any {
	shape := v.shape()
	properties := map[string]any{}
	required := []any{}
	for key := range shape.Properties {
		properties[key] = map[string]any{}
	}
	names := []string{}
	for key := range shape.Required {
		names = append(names, key)
	}
	sort.Strings(names)
	for _, key := range names {
		required = append(required, key)
	}
	return map[string]any{"type": "object", "properties": properties, "required": required}
}

// Project preserves valid child inputs. Schema validation remains authoritative:
// if resolved named-field projection is insufficient but the original object is
// valid, keep that explicitly schema-accepted object rather than drop its keys.
func (v *Validator) Project(inputs map[string]any, boundFields []string) map[string]any {
	shape := v.shape()
	for _, field := range boundFields {
		shape.Properties[field] = true
	}
	candidate := map[string]any{}
	original := map[string]any{}
	for key, value := range inputs {
		original[key] = value
		include := shape.Properties[key]
		for _, re := range shape.Patterns {
			include = include || re.MatchString(key)
		}
		if include {
			candidate[key] = value
		}
	}
	if v.Validate(candidate) == nil {
		return candidate
	}
	if v.Validate(original) == nil {
		return original
	}
	return candidate
}
