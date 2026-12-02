// @vitest-environment node
import { it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";
import { contentSecurityPolicy } from "./lib/server/csp";
it("issues unique nonces and overrides caller-supplied policy before Next renders", () => {
  vi.stubEnv("NODE_ENV", "production");
  const first = middleware(
    new NextRequest("http://localhost:3000/login", {
      headers: {
        "x-nonce": "caller-supplied",
        "content-security-policy": "script-src *",
      },
    }),
  );
  const second = middleware(new NextRequest("http://localhost:3000/login"));
  const policy = first.headers.get("content-security-policy")!;
  const nonce = policy.match(/'nonce-([^']+)'/)![1];
  expect(nonce).not.toBe("caller-supplied");
  expect(second.headers.get("content-security-policy")).not.toContain(
    `'nonce-${nonce}'`,
  );
  expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  expect(
    first.headers.get("x-middleware-request-content-security-policy"),
  ).toBe(policy);
  const scripts = policy
    .split(";")
    .find((value) => value.trim().startsWith("script-src "))!;
  expect(scripts).not.toContain("unsafe-inline");
  expect(scripts).not.toContain("unsafe-eval");
  expect(policy).toContain("connect-src 'self';");
  vi.unstubAllEnvs();
});
it("allows evaluation and only the same-origin WebSocket during development", () => {
  const policy = contentSecurityPolicy(
    "fixture-nonce",
    true,
    "http://localhost:3000",
  );
  expect(policy).toContain("'unsafe-eval'");
  expect(policy).toContain("connect-src 'self' ws://localhost:3000");
  expect(policy).toContain("style-src 'self' 'unsafe-inline'");
  expect(
    contentSecurityPolicy(
      "fixture-nonce",
      false,
      "https://studio.example.test",
    ),
  ).toContain("upgrade-insecure-requests");
});
