package contracttests

import (
    "encoding/json"
    "reflect"
    "testing"
    contracts "contextstudio/contracts"
)

func TestGeneratedPackagePreservesEveryOutcomeValue(t *testing.T) {
    for _, value := range []string{`"yes_with_conditions"`, `45`, `"manager_and_hr"`, `["Passport","Approval"]`, `null`} {
        original := []byte(`{"run_id":"run_contract","context":{"id":"ctx_contract","name":"Contract fixture","version":"1.0.0"},"outcome":{"type":"eligibility","value":`+value+`},"conditions":[],"rules":[],"facts":[],"missing":[],"citations":[],"trace_id":"contract","steps":[],"inputs":{}}`)
        var wire contracts.ContextPackage
        if err := json.Unmarshal(original, &wire); err != nil { t.Fatalf("decode %s: %v",value,err) }
        encoded, err := json.Marshal(wire)
        if err != nil { t.Fatalf("encode %s: %v",value,err) }
        var want, got map[string]any
        _ = json.Unmarshal(original,&want)
        _ = json.Unmarshal(encoded,&got)
        if !reflect.DeepEqual(want,got) { t.Fatalf("outcome changed: want %v got %v",want["outcome"],got["outcome"]) }
    }
}

func TestGeneratedMappingTargetPreservesDiscriminatedUnion(t *testing.T) {
    original:=[]byte(`{"kind":"field","fieldId":"hris.employee.employment_type"}`)
    var target contracts.MappingTarget
    if err:=json.Unmarshal(original,&target);err!=nil{t.Fatal(err)}
    encoded,err:=json.Marshal(target);if err!=nil{t.Fatal(err)}
    var want,got map[string]any
    _=json.Unmarshal(original,&want);_=json.Unmarshal(encoded,&got)
    if !reflect.DeepEqual(want,got){t.Fatalf("mapping changed: %s",encoded)}
}
