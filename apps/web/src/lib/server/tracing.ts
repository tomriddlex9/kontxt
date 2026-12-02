import "server-only";
import {
  context,
  propagation,
  trace,
  SpanKind,
  SpanStatusCode,
} from "@opentelemetry/api";
import { safeRoute } from "./trace-safety";
export const tracer = () => trace.getTracer("context-studio-web");
export async function withRequestTrace<T extends Response>(
  request: Request,
  work: () => Promise<T>,
): Promise<T> {
  const parent = propagation.extract(
    context.active(),
    Object.fromEntries(
      [...request.headers].filter(
        ([key]) => key === "traceparent" || key === "tracestate",
      ),
    ),
  );
  return context.with(parent, () =>
    tracer().startActiveSpan(
      "web.bff",
      {
        kind: SpanKind.SERVER,
        attributes: {
          "http.route": "/api/[...path]",
          "http.request.method": request.method,
        },
      },
      async (span) => {
        try {
          const response = await work();
          span.setAttribute("http.response.status_code", response.status);
          if (response.status >= 500)
            span.setStatus({ code: SpanStatusCode.ERROR });
          return response;
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw error;
        } finally {
          span.end();
        }
      },
    ),
  );
}
export async function traceUpstream(
  input: string,
  init: RequestInit,
  work: (headers: Headers) => Promise<Response>,
): Promise<Response> {
  const url = new URL(input);
  return tracer().startActiveSpan(
    "web.upstream",
    {
      kind: SpanKind.CLIENT,
      attributes: {
        "http.request.method": init.method ?? "GET",
        "http.route": safeRoute(url.pathname),
        "server.address": url.hostname,
      },
    },
    async (span) => {
      const headers = new Headers(init.headers);
      propagation.inject(context.active(), headers, {
        set: (carrier, key, value) => carrier.set(key, value),
      });
      try {
        const response = await work(headers);
        span.setAttribute("http.response.status_code", response.status);
        if (response.status >= 500)
          span.setStatus({ code: SpanStatusCode.ERROR });
        return response;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

export function activeTraceId() {
  return trace.getSpan(context.active())?.spanContext().traceId;
}
