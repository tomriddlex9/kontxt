"""OTel setup with request-body/header capture deliberately disabled."""
import os
from typing import Any

from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

_provider: TracerProvider | None = None


def configure_provider(environment: str, service_name: str = "studio-api") -> TracerProvider:
    global _provider
    if _provider is None:
        _provider = TracerProvider(resource=Resource.create({
            "service.name": service_name, "deployment.environment.name": environment,
        }))
        endpoint = os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT")
        if endpoint:
            _provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint.rstrip('/')+'/v1/traces')))
        trace.set_tracer_provider(_provider)
    return _provider


def configure(app: FastAPI, environment: str) -> None:
    configure_provider(environment)

    def safe_request(span: trace.Span, scope: dict[str, Any]) -> None:
        if span and span.is_recording():
            # Query parameters may contain a question. Never include them in telemetry.
            path = scope.get("path", "/")
            span.set_attribute("url.full", path)
            span.set_attribute("http.target", path)
            span.set_attribute("http.url", path)
            span.set_attribute("url.query", "")

    FastAPIInstrumentor.instrument_app(app, tracer_provider=_provider, server_request_hook=safe_request,
        excluded_urls="/healthz,/readyz", http_capture_headers_server_request=[],
        http_capture_headers_server_response=[],
        http_capture_headers_sanitize_fields=["authorization", "cookie", "set-cookie", ".*token.*", ".*secret.*"])


def correlation() -> dict[str, str]:
    context = trace.get_current_span().get_span_context()
    return ({"trace_id": format(context.trace_id, '032x'), "span_id": format(context.span_id, '016x')}
            if context.is_valid else {})
