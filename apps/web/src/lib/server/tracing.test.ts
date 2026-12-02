// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { withRequestTrace, activeTraceId } from "./tracing";
import { ApiErrorSchema } from "@/lib/contracts/schemas";
describe("actual BFF response error boundary", () => {
  it("normalizes canonical fields and matching trace headers while retaining cookies and retry metadata", async () => {
    let inside: string | undefined;
    const response = await withRequestTrace(
      new Request("https://example.test/api/settings"),
      async () => {
        inside = activeTraceId();
        const headers = new Headers({
          "content-type": "application/json",
          "retry-after": "7",
          allow: "GET",
          "cache-control": "public,max-age=3600",
          etag: "stale",
        });
        headers.append("set-cookie", "first=one; HttpOnly");
        headers.append("set-cookie", "second=two; HttpOnly");
        return new Response(
          JSON.stringify({
            code: "rate_limited",
            message: "Retry later.",
            owner: "Data owner",
            trace_id: "upstream",
            traceId: "legacy",
            access_token: "must-not-escape",
          }),
          { status: 429, headers },
        );
      },
    );
    const error = ApiErrorSchema.parse(await response.json());
    expect(error).toEqual({
      code: "rate_limited",
      message: "Retry later.",
      owner: "Data owner",
      trace_id: inside,
    });
    expect(error.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(response.headers.get("x-trace-id")).toBe(error.trace_id);
    expect(response.headers.get("x-request-id")).toBe(error.trace_id);
    expect(response.headers.get("retry-after")).toBe("7");
    expect(response.headers.get("allow")).toBe("GET");
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.has("etag")).toBe(false);
  });
  it("returns a safe unexpected500 without exposing exception messages or stacks", async () => {
    const response = await withRequestTrace(
      new Request("https://example.test/api/settings"),
      async () => {
        throw Error("sensitive-fixture-value");
      },
    );
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("sensitive-fixture-value");
    expect(text).not.toContain("Error:");
    const error = ApiErrorSchema.parse(JSON.parse(text));
    expect(error.code).toBe("internal_error");
    expect(response.headers.get("x-trace-id")).toBe(error.trace_id);
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
  it("preserves successful responses and never buffers SSE or other non-JSON streams", async () => {
    for (const [status, type] of [
      [200, "application/json"],
      [200, "text/plain"],
      [503, "text/event-stream"],
    ] as const) {
      const stream = new ReadableStream<Uint8Array>({
        pull() {
          throw Error("must not read stream");
        },
      });
      const original = new Response(stream, {
        status,
        headers: {
          "content-type": type,
          "cache-control": "no-cache,no-transform",
        },
      });
      const response = await withRequestTrace(
        new Request("https://example.test/api/events"),
        async () => original,
      );
      expect(response).toBe(original);
      expect(response.bodyUsed).toBe(false);
    }
  });
  it("keeps HEAD bodyless, including unexpected failures", async () => {
    for (const throwing of [false, true]) {
      const response = await withRequestTrace(
        new Request("https://example.test/api/settings", { method: "HEAD" }),
        async () => {
          if (throwing) throw Error("sensitive-fixture-value");
          return new Response(null, {
            status: 404,
            headers: { "content-type": "application/json", "retry-after": "2" },
          });
        },
      );
      expect(response.body).toBeNull();
      expect(response.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
  it("isolates fallback trace IDs across simultaneous requests without an OTel provider", async () => {
    const ids = await Promise.all(
      Array.from({ length: 4 }, () =>
        withRequestTrace(
          new Request("https://example.test/api/settings"),
          async () => {
            const id = activeTraceId();
            await Promise.resolve();
            expect(activeTraceId()).toBe(id);
            return Response.json(
              { code: "missing", message: "Not found." },
              { status: 404 },
            );
          },
        ).then((response) => response.json()),
      ),
    );
    expect(new Set(ids.map((error) => error.trace_id)).size).toBe(4);
    expect(activeTraceId()).toBeUndefined();
  });
  it("replaces malformed claimed JSON with a safe canonical error", async () => {
    const response = await withRequestTrace(
      new Request("https://example.test/api/settings"),
      async () =>
        new Response("sensitive-fixture-value", {
          status: 502,
          statusText: "sensitive-fixture-value",
          headers: { "content-type": "application/problem+json" },
        }),
    );
    const error = ApiErrorSchema.parse(await response.json());
    expect(error.code).toBe("request_failed");
    expect(error.message).not.toContain("sensitive-fixture-value");
    expect(response.statusText).not.toContain("sensitive-fixture-value");
  });
});
