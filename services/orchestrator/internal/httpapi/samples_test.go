package httpapi

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/rules"
)

type sampleRows struct {
	id  string
	row map[string]any
	err error
}

func (s sampleRows) ID() string                                            { return s.id }
func (s sampleRows) Fetch(context.Context, string) (map[string]any, error) { return s.row, s.err }
func sampleExecution() contracts.MappingSampleExecution {
	var r contracts.MappingSampleExecution
	_ = json.Unmarshal([]byte(`{"employee_id":"E1042","domain":"HR","actor":{"id":"owner","roles":["context_owner"],"domains":["HR"]},"binding":{"fact":"Balance","var":"request.sample","source":"leave","field":"pl_balance"},"access":[{"data_product":"leave","mode":"test","fields":["pl_balance"]}]}`), &r)
	return r
}

func TestMappingSampleUsesTestGatewayAndSharedBindingCalculations(t *testing.T) {
	s, _ := fixtureService(t)
	compiler, _ := rules.NewCompiler()
	live := []gateway.Source{sampleRows{id: "leave", row: map[string]any{"pl_balance": 18.}}}
	test := []gateway.Source{sampleRows{id: "leave", row: map[string]any{"pl_balance": 55.}}, sampleRows{id: "hris", row: map[string]any{"date_of_joining": time.Now().UTC().AddDate(0, 0, -10).Format("2006-01-02")}}}
	s.E = engine.New(gateway.NewWithTestSources(time.Second, time.Minute, live, test), compiler, s.AccessKey)
	request := sampleExecution()
	h := s.Routes()
	w := requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, request)
	var response contracts.MappingSampleValue
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || w.Code != 200 || !response.Available || string(response.Value) != "55" {
		t.Fatal("sample read live source or failed", w.Code, w.Body.String(), err)
	}
	if response.Cached {
		t.Fatal("first test read marked cached")
	}
	w = requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, request)
	_ = json.Unmarshal(w.Body.Bytes(), &response)
	if !response.Cached {
		t.Fatal("shared gateway cache not used")
	}
	request.Binding.Source = "derived"
	request.Binding.Field = ""
	request.Binding.Expr = "days_since(hris.date_of_joining)"
	request.Access = []contracts.ManifestAccessGrant{{DataProduct: "hris", Mode: "test", Fields: []string{"date_of_joining"}}}
	w = requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, request)
	_ = json.Unmarshal(w.Body.Bytes(), &response)
	if w.Code != 200 || !response.Available || string(response.Value) != "10" {
		t.Fatal("shared date binder not applied", w.Code, w.Body.String())
	}
	request.Binding.Source = "question"
	request.Binding.Expr = ""
	request.Binding.Field = "sample"
	request.Access = []contracts.ManifestAccessGrant{}
	for _, input := range []string{"0", "false"} {
		request.Input = json.RawMessage(input)
		w = requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, request)
		_ = json.Unmarshal(w.Body.Bytes(), &response)
		if w.Code != 200 || !response.Available || string(response.Value) != input {
			t.Fatal("zero/false question input became missing", w.Body.String())
		}
	}
	request.Input = json.RawMessage(`"private sample"`)
	request.Binding.Pii = true
	w = requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, request)
	_ = json.Unmarshal(w.Body.Bytes(), &response)
	if !response.Masked || string(response.Value) != `"[redacted]"` || strings.Contains(w.Body.String(), "private sample") {
		t.Fatal("PII sample exposed", w.Body.String())
	}
}

func TestMappingSampleFailsClosedWithoutTestAccessAndReportsMissing(t *testing.T) {
	s, _ := fixtureService(t)
	h := s.Routes()
	original := sampleExecution()
	for _, change := range []func(*contracts.MappingSampleExecution){func(r *contracts.MappingSampleExecution) { r.Access = nil }, func(r *contracts.MappingSampleExecution) { r.Access[0].Mode = "live" }, func(r *contracts.MappingSampleExecution) { r.Actor.Roles = []string{"asker"} }, func(r *contracts.MappingSampleExecution) { r.Actor.Domains = []contracts.Domain{"IT"} }} {
		raw, _ := json.Marshal(original)
		var request contracts.MappingSampleExecution
		_ = json.Unmarshal(raw, &request)
		change(&request)
		w := requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, request)
		if w.Code != 403 {
			t.Fatal("sample permissions bypassed", w.Code, w.Body.String())
		}
	}
	if w := requestHTTP(h, "/v1/internal/mapping-samples", "", original); w.Code != 401 {
		t.Fatal("public mapping sample accepted")
	}
	missing := original
	missing.Binding.Source = "device"
	missing.Binding.Field = "vpn_enrolled"
	missing.EmployeeId = "E1301"
	missing.Access = []contracts.ManifestAccessGrant{{DataProduct: "device", Mode: "test", Fields: []string{"vpn_enrolled"}}}
	w := requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, missing)
	var value contracts.MappingSampleValue
	_ = json.Unmarshal(w.Body.Bytes(), &value)
	if w.Code != 200 || value.Available || value.Reason != "missing" || string(value.Value) != "null" {
		t.Fatal("missing sample fabricated", w.Code, w.Body.String())
	}
	unavailable := original
	unavailable.Binding.Source = "unconfigured"
	unavailable.Access = []contracts.ManifestAccessGrant{{DataProduct: "unconfigured", Mode: "test", Fields: []string{"pl_balance"}}}
	w = requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, unavailable)
	var outage contracts.MappingSampleValue
	_ = json.Unmarshal(w.Body.Bytes(), &outage)
	if w.Code != 200 || outage.Available || outage.Reason != "source_unavailable" {
		t.Fatal("source outage became missing sample", w.Code, w.Body.String())
	}
	bad := original
	bad.Binding.Source = "derived"
	bad.Binding.Field = ""
	bad.Binding.Expr = "arbitrary_sql(leave.pl_balance)"
	if w = requestHTTP(h, "/v1/internal/mapping-samples", s.InternalToken, bad); w.Code != 422 {
		t.Fatal("arbitrary sample calculation accepted", w.Code)
	}
}
