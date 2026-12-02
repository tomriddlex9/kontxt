// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
const upstream = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/upstream-fetch", () => ({ upstreamFetch: upstream }));
vi.mock("@/lib/server/studio", () => ({
  studioUrl: () => "http://studio.test",
}));
vi.mock("@/lib/server/logger", () => ({
  logger: { info: () => {}, error: () => {} },
}));
vi.mock("@/lib/server/tracing", () => ({
  activeTraceId: () => "11111111111111111111111111111111",
  withRequestTrace: (_request: Request, work: () => Promise<Response>) =>
    work(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "opaque-fixture" }) }),
}));
import { POST, GET } from "./route";
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
beforeEach(() => upstream.mockReset());
async function post(
  path: string,
  body: unknown,
  origin = "http://localhost:3000",
) {
  return POST(
    new NextRequest(`http://localhost:3000/api/${path}`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ path: path.split("/") }) },
  );
}
describe("authenticated BFF boundary", () => {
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
