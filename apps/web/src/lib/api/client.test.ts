import { describe, it, expect, vi } from "vitest";
import { api, ApiError, json } from "./client";
describe("BFF client", () => {
  it("uses same origin credentials and structured inputs without browser tokens", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal("fetch", fetch);
    await api("/contexts/ctx_wfa:run", json({ inputs: { days: 5 } }));
    expect(fetch).toHaveBeenCalledWith(
      "/api/contexts/ctx_wfa:run",
      expect.objectContaining({
        credentials: "same-origin",
        body: JSON.stringify({ inputs: { days: 5 } }),
        headers: { "content-type": "application/json" },
      }),
    );
  });
  it("preserves actionable service errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: "forbidden",
            message: "Contact the data owner.",
            traceId: "trace-1",
          }),
          { status: 403 },
        ),
      ),
    );
    await expect(api("/data-products")).rejects.toMatchObject({
      code: "forbidden",
      message: "Contact the data owner.",
      traceId: "trace-1",
      status: 403,
    });
  });
  it("fails clearly on invalid error JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("bad gateway", { status: 502 })),
    );
    await expect(api("/bootstrap")).rejects.toBeInstanceOf(ApiError);
  });
});
