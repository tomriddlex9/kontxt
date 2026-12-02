package contracttests

import (
	contracts "contextstudio/contracts"
	"encoding/json"
	"reflect"
	"testing"
)

func TestGeneratedPackagePreservesEveryOutcomeValue(t *testing.T) {
	for _, value := range []string{`"yes_with_conditions"`, `45`, `"manager_and_hr"`, `["Passport","Approval"]`, `null`} {
		original := []byte(`{"run_id":"run_contract","context":{"id":"ctx_contract","name":"Contract fixture","version":"1.0.0"},"outcome":{"type":"eligibility","value":` + value + `},"conditions":[],"rules":[],"facts":[],"missing":[],"citations":[],"trace_id":"contract","steps":[],"inputs":{}}`)
		var wire contracts.ContextPackage
		if err := json.Unmarshal(original, &wire); err != nil {
			t.Fatalf("decode %s: %v", value, err)
		}
		encoded, err := json.Marshal(wire)
		if err != nil {
			t.Fatalf("encode %s: %v", value, err)
		}
		var want, got map[string]any
		_ = json.Unmarshal(original, &want)
		_ = json.Unmarshal(encoded, &got)
		if !reflect.DeepEqual(want, got) {
			t.Fatalf("outcome changed: want %v got %v", want["outcome"], got["outcome"])
		}
	}
}

func TestGeneratedMappingTargetPreservesDiscriminatedUnion(t *testing.T) {
	original := []byte(`{"kind":"field","fieldId":"hris.employee.employment_type"}`)
	var target contracts.MappingTarget
	if err := json.Unmarshal(original, &target); err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(target)
	if err != nil {
		t.Fatal(err)
	}
	var want, got map[string]any
	_ = json.Unmarshal(original, &want)
	_ = json.Unmarshal(encoded, &got)
	if !reflect.DeepEqual(want, got) {
		t.Fatalf("mapping changed: %s", encoded)
	}
}

func TestSourceFoundationRoundTripPreservesScopeAndUnverifiedCapabilities(t *testing.T) {
	original := []byte(`{"schemaVersion":"2","id":"source_contract","name":"Employee warehouse","kind":"databricks","scope":{"organizationId":"org_local","businessUnitId":"bu_default","domain":"HR"},"ownerId":"usr_data","configuration":{},"status":"unconfigured","credentialReferenceConfigured":false,"capabilities":{"discovery":false,"profiling":false,"liveRead":false,"materialization":false,"incrementalRefresh":false,"changeDataCapture":false,"timeTravel":false},"verification":{"local":{"status":"passed","checkedAt":"2026-12-02T00:00:00Z","evidenceId":"evidence_contract"},"live":{"status":"not_run"}},"createdAt":"2026-12-02T00:00:00+00:00","updatedAt":"2026-12-02T00:00:00Z"}`)
	var source contracts.SourceConnectionV2
	if err := json.Unmarshal(original, &source); err != nil {
		t.Fatal(err)
	}
	if source.Scope.OrganizationId != "org_local" || source.Scope.BusinessUnitId != "bu_default" || source.Scope.Domain != "HR" {
		t.Fatal("source scope changed")
	}
	if source.CredentialReferenceConfigured || source.Capabilities.LiveRead || source.Capabilities.Materialization {
		t.Fatal("unavailable source capability was enabled")
	}
	encoded, err := json.Marshal(source)
	if err != nil {
		t.Fatal(err)
	}
	var want, got map[string]any
	if err := json.Unmarshal(original, &want); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(want, got) {
		t.Fatalf("source metadata changed during round trip")
	}
	if _, exists := got["secretReference"]; exists {
		t.Fatal("public source contract contains a secret reference")
	}
}

func TestSemanticTargetRoundTripRetainsExactProductVersion(t *testing.T) {
	original := []byte(`{"kind":"multi_attribute","attributes":[{"dataProductId":"dp_employee","dataProductVersion":"1.0.0","attributeId":"employment_country"},{"dataProductId":"dp_employee","dataProductVersion":"1.0.0","attributeId":"residence_country"}],"relationshipIds":[]}`)
	var target contracts.SemanticBindingTargetV2
	if err := json.Unmarshal(original, &target); err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(target)
	if err != nil {
		t.Fatal(err)
	}
	var want, got map[string]any
	_ = json.Unmarshal(original, &want)
	_ = json.Unmarshal(encoded, &got)
	if !reflect.DeepEqual(want, got) {
		t.Fatal("semantic target lost its discriminant or version pins")
	}
}
