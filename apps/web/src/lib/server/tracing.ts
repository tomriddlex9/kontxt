import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { ApiError as ErrorEnvelope } from "@/lib/contracts/models";
import {
  context,
  propagation,
  trace,
  SpanKind,
  SpanStatusCode,
  isSpanContextValid,
} from "@opentelemetry/api";
import { BodyTooLargeError } from "./request-body";
import { safeRoute } from "./trace-safety";
export const tracer = () => trace.getTracer("context-studio-web");
const requestTrace = new AsyncLocalStorage<string>();
const errorHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};
const safeMessage =
  "The request could not be completed. Retry or contact your administrator.";
function errorResponse(
  status: number,
  traceId: string,
  payload: unknown,
  original?: Response,
  head = false,
): Response {
  const data =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : {};
  const envelope: ErrorEnvelope = {
    code:
      "code" in data && typeof data.code === "string" && data.code
        ? data.code
        : "request_failed",
    message:
      "message" in data && typeof data.message === "string" && data.message
        ? data.message
        : safeMessage,
    ...("owner" in data && typeof data.owner === "string"
      ? { owner: data.owner }
      : {}),
    trace_id: traceId,
  };
  const headers = new Headers(original?.headers);
  for (const [key, value] of Object.entries(errorHeaders))
    headers.set(key, value);
  for (const key of ["content-length", "content-encoding", "etag"])
    headers.delete(key);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("x-trace-id", traceId);
  headers.set("x-request-id", traceId);
  return new Response(head ? null : JSON.stringify(envelope), {
    status,
    headers,
  });
}
async function normalizeError(
  request: Request,
  response: Response,
  traceId: string,
): Promise<Response> {
  if (
    response.status < 400 ||
    !/^application\/(?:[\w.-]+\+)?json(?:;|$)/i.test(
      response.headers.get("content-type") ?? "",
    )
  )
    return response;
  const head = request.method === "HEAD";
  const payload: unknown = head
    ? undefined
    : await response.json().catch(() => undefined);
  return errorResponse(response.status, traceId, payload, response, head);
}
export async function withRequestTrace(
  request: Request,
  work: () => Promise<Response>,
): Promise<Response> {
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
        const spanContext = span.spanContext();
        const traceId = isSpanContextValid(spanContext)
          ? spanContext.traceId
          : crypto.randomUUID().replaceAll("-", "");
        return requestTrace.run(traceId, async () => {
          try {
            const response = await normalizeError(
              request,
              await work(),
              traceId,
            );
            span.setAttribute("http.response.status_code", response.status);
            if (response.status >= 500)
              span.setStatus({ code: SpanStatusCode.ERROR });
            return response;
          } catch (error) {
            if (error instanceof BodyTooLargeError) {
              span.setAttribute("http.response.status_code", error.status);
              return errorResponse(
                error.status,
                traceId,
                { code: error.code, message: error.message },
                undefined,
                request.method === "HEAD",
              );
            }
            // Exception messages, values and stacks may contain questions or credentials.
            span.setAttribute("http.response.status_code", 500);
            span.setStatus({ code: SpanStatusCode.ERROR });
            return errorResponse(
              500,
              traceId,
              { code: "internal_error", message: safeMessage },
              undefined,
              request.method === "HEAD",
            );
          } finally {
            span.end();
          }
        });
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
  const current = trace.getSpan(context.active())?.spanContext();
  return (
    requestTrace.getStore() ??
    (current && isSpanContextValid(current) ? current.traceId : undefined)
  );
}
