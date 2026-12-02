package engine_test

import (
	"context"
	"testing"

	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

// Verify exported SDK records, rather than merely counting package timings.
func TestExportedTraceCorrelatesRunStepsAndDataWithoutFacts(t *testing.T) {
	prior := otel.GetTracerProvider()
	exporter := tracetest.NewInMemoryExporter()
	provider := sdktrace.NewTracerProvider(sdktrace.WithSyncer(exporter))
	otel.SetTracerProvider(provider)
	defer func() { otel.SetTracerProvider(prior); _ = provider.Shutdown(context.Background()) }()
	e, _ := setup(t)
	result, err := e.Run(context.Background(), "ctx_wfa", request("E1042", 5, 10), owner)
	if err != nil {
		t.Fatal(err)
	}
	steps, fetches, runs := 0, 0, 0
	requirements := map[int64]bool{}
	for _, span := range exporter.GetSpans() {
		if span.SpanContext.TraceID().String() != result.TraceID {
			t.Fatal("uncorrelated exported span", span.Name)
		}
		switch span.Name {
		case "context.run":
			runs++
		case "data.fetch":
			fetches++
		default:
			steps++
		}
		for _, a := range span.Attributes {
			if a.Key == "requirement" {
				requirements[a.Value.AsInt64()] = true
			}
			if a.Key == "employee_id" || a.Key == "question" || a.Key == "inputs" || a.Key == "facts" || a.Key == "authorization" {
				t.Fatal("sensitive business material entered telemetry", a.Key)
			}
		}
	}
	if runs != 1 || steps != 9 || fetches != 4 || len(requirements) != 9 {
		t.Fatalf("exported SDK trace incomplete: runs=%d steps=%d fetches=%d requirements=%v", runs, steps, fetches, requirements)
	}
}
