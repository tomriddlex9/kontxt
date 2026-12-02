// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { sourceExample, sourceScopeExamples } from "@/test/source-v2";
const upstream = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/upstream-fetch", () => ({ upstreamFetch: upstream }));
vi.mock("@/lib/server/studio", () => ({
  studioUrl: () => "http://studio.test",
}));
vi.mock("@/lib/server/logger", () => ({
  logger: { info: () => {}, error: () => {} },
}));
vi.mock("server-only", () => ({}));
const sessionCookie = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: sessionCookie }),
}));
import { POST, GET, HEAD } from "./route";
function streamMutation(
  path: string,
  body: ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
) {
  const init = {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      ...headers,
    },
    body,
    duplex: "half" as const,
  };
  return new NextRequest(`http://localhost:3000/api/${path}`, init);
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
beforeEach(() => {
  upstream.mockReset();
  sessionCookie.mockReturnValue({ value: "opaque-fixture" });
  vi.unstubAllEnvs();
});
async function post(
  path: string,
  body: unknown,
  origin = "http://localhost:3000",
) {
  return POST(
    new NextRequest(`http://localhost:3000/api/${path}`, {
      method: "POST",
      headers: {
        origin,
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ path: path.split("/") }) },
  );
}
describe("authenticated BFF boundary", () => {
  it.each([
    [
      "v2/sources?domain=HR&limit=25",
      { schemaVersion: "2", items: [sourceExample] },
    ],
    ["v2/source-scopes", { schemaVersion: "2", items: sourceScopeExamples }],
    ["v2/sources/source_example", sourceExample],
  ])(
    "forwards the allowlisted %s path to v2 with the session",
    async (path, document) => {
      upstream.mockResolvedValueOnce(json(document));
      const response = await GET(
        new NextRequest(`http://localhost:3000/api/${path}`),
        { params: Promise.resolve({ path: path.split("?")[0].split("/") }) },
      );
      expect(response.status).toBe(200);
      expect(upstream.mock.calls[0][0]).toBe(`http://studio.test/${path}`);
      expect(upstream.mock.calls[0][1].headers.get("authorization")).toBe(
        "Bearer opaque-fixture",
      );
    },
  );
  it("requires a session before reading a source mutation body", async () => {
    sessionCookie.mockReturnValue(undefined);
    const request = streamMutation(
      "v2/sources",
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{}"));
          controller.close();
        },
      }),
    );
    const read = vi.spyOn(request.body!, "getReader");
    const response = await POST(request, {
      params: Promise.resolve({ path: ["v2", "sources"] }),
    });
    expect(response.status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([
    "v2/internal/users",
    "v2/oauth/token",
    "v2/auth/preview",
    "v2/sources/source_example:test",
    "v2/sources/source_example/discover",
  ])("blocks unapproved v2 aliases including %s", async (path) => {
    const response = await post(path, {});
    expect(response.status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
  it("permits only the approved source methods and keeps mutation origin checks", async () => {
    expect((await post("v2/source-scopes", {})).status).toBe(405);
    expect((await post("v2/sources/source_example", {})).status).toBe(405);
    expect(
      (await post("v2/sources", {}, "https://untrusted.example")).status,
    ).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    upstream.mockResolvedValueOnce(
      json({ ...sourceExample, status: "disabled" }),
    );
    expect((await post("v2/sources/source_example:disable", {})).status).toBe(
      200,
    );
    expect(upstream.mock.calls[0][0]).toBe(
      "http://studio.test/v2/sources/source_example:disable",
    );
  });
  it.each([
    { ...sourceExample, secretReference: "synthetic-private-marker" },
    {
      ...sourceExample,
      configuration: { password: "synthetic-private-marker" },
    },
    {
      schemaVersion: "2",
      items: [
        { ...sourceExample, secretReference: "synthetic-private-marker" },
      ],
    },
  ])(
    "fails closed before a private source field reaches the browser",
    async (document) => {
      upstream.mockResolvedValueOnce(json(document));
      const path =
        "items" in document
          ? ["v2", "sources"]
          : ["v2", "sources", "source_example"];
      const response = await GET(
        new NextRequest(`http://localhost:3000/api/${path.join("/")}`),
        { params: Promise.resolve({ path }) },
      );
      expect(response.status).toBe(502);
      expect(await response.text()).not.toContain("synthetic-private-marker");
    },
  );
  it("stores login sessions only in the HttpOnly cookie", async () => {
    upstream.mockResolvedValueOnce(
      json({ session_token: "new-opaque-fixture", user: { id: "usr_test" } }),
    );
    const response = await post("auth/login", {
      email: "owner@example.test",
      password: "synthetic-password",
    });
    expect(await response.json()).toEqual({ user: { id: "usr_test" } });
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("SameSite=lax");
  });
  it("never returns runtime access tokens to the browser", async () => {
    upstream.mockResolvedValueOnce(
      json({ user: { id: "usr_test" }, access_token: "server-only-fixture" }),
    );
    const response = await GET(
      new NextRequest("http://localhost:3000/api/auth/me"),
      { params: Promise.resolve({ path: ["auth", "me"] }) },
    );
    expect(await response.json()).toEqual({ user: { id: "usr_test" } });
  });
  it("exchanges preview authority server-side and strips the browser field", async () => {
    upstream
      .mockResolvedValueOnce(
        json({ user: { id: "usr_owner" }, access_token: "owner-fixture" }),
      )
      .mockResolvedValueOnce(json({ access_token: "attenuated-fixture" }))
      .mockResolvedValueOnce(json({ run_id: "run_fixture" }));
    const response = await post("ask", {
      question: "Can I take leave?",
      preview_as: "E1042",
    });
    expect(response.status).toBe(200);
    expect(upstream.mock.calls[1][0]).toBe(
      "http://studio.test/v1/auth/preview",
    );
    expect(JSON.parse(upstream.mock.calls[1][1].body)).toEqual({
      employeeId: "E1042",
    });
    const forwarded = upstream.mock.calls[2][1];
    expect(forwarded.headers.get("authorization")).toBe(
      "Bearer attenuated-fixture",
    );
    expect(JSON.parse(forwarded.body)).toEqual({
      question: "Can I take leave?",
      mode: "live",
    });
  });
  it("does not fall back to owner authority when preview is denied", async () => {
    upstream
      .mockResolvedValueOnce(
        json({ user: { id: "usr_owner" }, access_token: "owner-fixture" }),
      )
      .mockResolvedValueOnce(
        json(
          {
            code: "preview_forbidden",
            message: "This person is outside your scope.",
          },
          403,
        ),
      );
    const response = await post("ask", {
      question: "Can I take leave?",
      preview_as: "E1301",
    });
    expect(response.status).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
  it("blocks direct token grants and cross-site mutations", async () => {
    expect((await post("auth/preview", { employeeId: "E1042" })).status).toBe(
      403,
    );
    expect(
      (await post("contexts", {}, "https://untrusted.example")).status,
    ).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
});

it("rejects decoded path aliases before private endpoint checks", async () => {
  for (const path of [
    ["auth", "preview?x"],
    ["auth", "preview/"],
    ["auth", "%70review"],
    ["auth", "x", "..", "preview"],
  ]) {
    const response = await POST(
      new NextRequest("http://localhost:3000/api/auth/preview%3Fx", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: "{}",
      }),
      { params: Promise.resolve({ path }) },
    );
    expect(response.status).toBe(400);
  }
  expect(upstream).not.toHaveBeenCalled();
});
it("strips token-shaped fields from any proxied JSON object", async () => {
  upstream.mockResolvedValueOnce(
    json({
      allowed: true,
      access_token: "server-only-fixture",
      session_token: "opaque-fixture",
    }),
  );
  const response = await GET(
    new NextRequest("http://localhost:3000/api/settings"),
    { params: Promise.resolve({ path: ["settings"] }) },
  );
  expect(await response.json()).toEqual({ allowed: true });
});

it("uses the access token from the complete Studio auth identity response", async () => {
  upstream
    .mockResolvedValueOnce(
      json({ user: { id: "usr_owner" }, access_token: "owner-fixture" }),
    )
    .mockResolvedValueOnce(json({ run_id: "run_fixture" }));
  const response = await post("ask", { question: "Can Priya take leave?" });
  expect(response.status).toBe(200);
  expect(upstream.mock.calls[1][1].headers.get("authorization")).toBe(
    "Bearer owner-fixture",
  );
});

it("reads the runtime catalog with a server token and no GET body", async () => {
  upstream
    .mockResolvedValueOnce(
      json({ user: { id: "usr_owner" }, access_token: "owner-fixture" }),
    )
    .mockResolvedValueOnce(
      json([{ id: "ctx_wfa", name: "Work from abroad", version: "1.0.0" }]),
    );
  const response = await GET(
    new NextRequest("http://localhost:3000/api/runtime/contexts"),
    { params: Promise.resolve({ path: ["runtime", "contexts"] }) },
  );
  expect(response.status).toBe(200);
  expect(upstream.mock.calls[1][0]).toMatch(/\/v1\/contexts$/);
  expect(upstream.mock.calls[1][1].body).toBeUndefined();
  expect(upstream.mock.calls[1][1].headers.get("authorization")).toBe(
    "Bearer owner-fixture",
  );
  expect(await response.json()).toEqual([
    { id: "ctx_wfa", name: "Work from abroad", version: "1.0.0" },
  ]);
});
it("keeps OAuth exchanges out of the generic browser proxy", async () => {
  expect((await post("oauth/token", {})).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
});

async function mappedLogin(
  origin: string | undefined,
  headers: Record<string, string> = {},
) {
  return POST(
    new NextRequest("http://container.internal:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:13000",
        ...(origin ? { origin } : {}),
        ...headers,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        email: "owner@example.test",
        password: "synthetic-password",
      }),
    }),
    { params: Promise.resolve({ path: ["auth", "login"] }) },
  );
}
it("accepts the actual public Host port rather than the container request URL", async () => {
  upstream.mockResolvedValueOnce(
    json({ session_token: "mapped-fixture", user: { id: "usr_test" } }),
  );
  const response = await mappedLogin("http://localhost:13000");
  expect(response.status).toBe(200);
  expect(response.headers.get("set-cookie")).not.toContain("Secure");
});
it("rejects missing/foreign origins and ignores arbitrary forwarded authority headers", async () => {
  expect((await mappedLogin(undefined)).status).toBe(403);
  expect((await mappedLogin("https://attacker.example")).status).toBe(403);
  expect(
    (
      await mappedLogin("https://attacker.example", {
        "x-forwarded-host": "attacker.example",
        "x-forwarded-proto": "https",
      })
    ).status,
  ).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  upstream.mockResolvedValueOnce(
    json({ session_token: "mapped-fixture", user: { id: "usr_test" } }),
  );
  expect(
    (
      await mappedLogin("http://localhost:13000", {
        "x-forwarded-host": "attacker.example",
        "x-forwarded-proto": "https",
      })
    ).status,
  ).toBe(200);
});
it("uses the configured HTTPS origin for CSRF and secure cookies behind an HTTP proxy", async () => {
  vi.stubEnv("APP_ORIGIN", "https://studio.example.test");
  expect((await mappedLogin("http://localhost:13000")).status).toBe(403);
  upstream.mockResolvedValueOnce(
    json({ session_token: "secure-fixture", user: { id: "usr_test" } }),
  );
  const response = await mappedLogin("https://studio.example.test");
  expect(response.status).toBe(200);
  expect(response.headers.get("set-cookie")).toContain("Secure");
});
it("fails closed for invalid configured origins", async () => {
  for (const origin of [
    "ftp://studio.example.test",
    "https://user:secret@studio.example.test",
    "https://studio.example.test/path",
    "https://studio.example.test/../",
    "https://studio.example.test/%2e%2e",
    "https://studio.example.test/?",
    "https://studio.example.test/#fragment",
  ]) {
    vi.stubEnv("APP_ORIGIN", origin);
    expect((await mappedLogin("http://localhost:13000")).status).toBe(403);
  }
  expect(upstream).not.toHaveBeenCalled();
});

it("normalizes early401 and invalid origins through the actual trace wrapper", async () => {
  sessionCookie.mockReturnValue(undefined);
  const unauthorized = await GET(
    new NextRequest("http://localhost:3000/api/runtime/contexts"),
    { params: Promise.resolve({ path: ["runtime", "contexts"] }) },
  );
  const forbidden = await post("contexts", {}, "https://untrusted.example");
  for (const response of [unauthorized, forbidden]) {
    const error = await response.json();
    expect(error.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(response.headers.get("x-trace-id")).toBe(error.trace_id);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
  expect(upstream).not.toHaveBeenCalled();
});
it("retains upstream404 owner and quota Retry-After instead of converting them into authentication failures", async () => {
  upstream.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        code: "not_found",
        message: "No such item.",
        owner: "Data owner",
      }),
      {
        status: 404,
        headers: { "content-type": "application/json", "retry-after": "5" },
      },
    ),
  );
  const missing = await GET(
    new NextRequest("http://localhost:3000/api/settings"),
    { params: Promise.resolve({ path: ["settings"] }) },
  );
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({
    code: "not_found",
    message: "No such item.",
    owner: "Data owner",
  });
  expect(missing.headers.get("retry-after")).toBe("5");
  upstream.mockResolvedValueOnce(
    new Response(
      JSON.stringify({ code: "rate_limited", message: "Retry later." }),
      {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "3" },
      },
    ),
  );
  const limited = await post("ask", { question: "Synthetic question" });
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("3");
  expect(await limited.json()).toMatchObject({
    code: "rate_limited",
    message: "Retry later.",
  });
});
it("keeps successful HEAD,204 and non-JSON streams intact", async () => {
  for (const method of ["HEAD", "GET"]) {
    upstream.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const handler = method === "HEAD" ? HEAD : GET;
    const response = await handler(
      new NextRequest("http://localhost:3000/api/settings", { method }),
      { params: Promise.resolve({ path: ["settings"] }) },
    );
    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
  }
  upstream.mockResolvedValueOnce(
    new Response("synthetic stream", {
      headers: { "content-type": "text/plain" },
    }),
  );
  const response = await GET(
    new NextRequest("http://localhost:3000/api/settings"),
    { params: Promise.resolve({ path: ["settings"] }) },
  );
  expect(response.headers.get("content-type")).toContain("text/plain");
  expect(await response.text()).toBe("synthetic stream");
});
it("returns a canonical503 for network failure and a safe500 for unexpected local failure", async () => {
  upstream.mockRejectedValueOnce(Error("sensitive-fixture-value"));
  const unavailable = await GET(
    new NextRequest("http://localhost:3000/api/settings"),
    { params: Promise.resolve({ path: ["settings"] }) },
  );
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toMatchObject({
    code: "service_unavailable",
    trace_id: unavailable.headers.get("x-trace-id"),
  });
  sessionCookie.mockImplementationOnce(() => {
    throw Error("sensitive-fixture-value");
  });
  const unexpected = await GET(
    new NextRequest("http://localhost:3000/api/settings"),
    { params: Promise.resolve({ path: ["settings"] }) },
  );
  expect(unexpected.status).toBe(500);
  expect(await unexpected.text()).not.toContain("sensitive-fixture-value");
});
it("does not expose token-shaped non-JSON or malformed authentication successes", async () => {
  for (const type of ["text/plain", "text/event-stream", "application/json"]) {
    upstream.mockResolvedValueOnce(
      new Response(
        type === "application/json"
          ? JSON.stringify("private-synthetic-token")
          : "private-synthetic-token",
        { headers: { "content-type": type } },
      ),
    );
    const response = await GET(
      new NextRequest("http://localhost:3000/api/auth/me"),
      { params: Promise.resolve({ path: ["auth", "me"] }) },
    );
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain("private-synthetic-token");
    expect(JSON.parse(text)).toMatchObject({
      code: "invalid_response",
      trace_id: response.headers.get("x-trace-id"),
    });
  }
});

it("rejects unauthenticated runtime requests before pulling their bodies", async () => {
  sessionCookie.mockReturnValue(undefined);
  const pull = vi.fn();
  const request = streamMutation(
    "ask",
    new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 }),
  );
  const response = await POST(request, {
    params: Promise.resolve({ path: ["ask"] }),
  });
  expect(response.status).toBe(401);
  expect(pull).not.toHaveBeenCalled();
  expect(upstream).not.toHaveBeenCalled();
});
it("returns canonical413 for actual chunk overflow, independent of declared length", async () => {
  let index = 0;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        controller.enqueue(new Uint8Array(index++ === 0 ? 2_000_000 : 1));
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  const request = streamMutation("contexts", body, { "content-length": "1" });
  const response = await POST(request, {
    params: Promise.resolve({ path: ["contexts"] }),
  });
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({
    code: "body_too_large",
    trace_id: response.headers.get("x-trace-id"),
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(cancel).toHaveBeenCalledOnce();
  expect(request.body?.locked).toBe(false);
  expect(upstream).not.toHaveBeenCalled();
});
it("forwards valid UTF-8 mutation text exactly without reserializing it", async () => {
  const text = ' {"label":"café 🌞"}\n';
  upstream.mockResolvedValueOnce(json({ ok: true }));
  const request = new NextRequest("http://localhost:3000/api/contexts", {
    method: "POST",
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
    body: text,
  });
  const response = await POST(request, {
    params: Promise.resolve({ path: ["contexts"] }),
  });
  expect(response.status).toBe(200);
  expect(upstream.mock.calls[0][1].body).toBe(text);
});
