import { registerOTel } from "@vercel/otel";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-base";
import { safeSpanAttributes } from "./trace-safety";
export function registerTracing() {
  const exporter = new OTLPTraceExporter();
  const sanitized: SpanExporter = {
    export(spans, result) {
      const safe = spans.map((span) => {
        const copy = Object.create(span) as ReadableSpan;
        Object.defineProperties(copy, {
          name: {
            value: ["web.bff", "web.upstream"].includes(span.name)
              ? span.name
              : "web.request",
          },
          attributes: { value: safeSpanAttributes(span.attributes) },
          events: { value: [] },
          links: { value: [] },
        });
        return copy;
      });
      exporter.export(safe, result);
    },
    shutdown: () => exporter.shutdown(),
  };
  registerOTel({
    serviceName: "context-studio-web",
    instrumentations: [],
    traceExporter: sanitized,
  });
}
