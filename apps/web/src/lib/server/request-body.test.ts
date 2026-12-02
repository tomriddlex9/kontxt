// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  BodyTooLargeError,
  MAX_REQUEST_BODY_BYTES,
  readBoundedRequestBody,
} from "./request-body";
function request(
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
  onCancel = vi.fn(),
) {
  let index = 0;
  const pull = vi.fn(
    (controller: ReadableStreamDefaultController<Uint8Array>) => {
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else controller.close();
    },
  );
  const body = new ReadableStream<Uint8Array>(
    { pull, cancel: onCancel },
    { highWaterMark: 0 },
  );
  const req = new Request("http://example.test/api/upload", {
    method: "POST",
    headers,
    body,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  return { req, pull, onCancel };
}
describe("bounded request byte reader", () => {
  it("preserves exact UTF-8 text and whitespace across split multibyte characters", async () => {
    const text = '  {"label":"café 🌞"}\n';
    const bytes = new TextEncoder().encode(text);
    const { req } = request(
      Array.from(bytes, (value) => new Uint8Array([value])),
    );
    expect(await readBoundedRequestBody(req)).toBe(text);
    expect(req.body?.locked).toBe(false);
  });
  it("accepts the exact actual-byte limit", async () => {
    const { req } = request([new Uint8Array(MAX_REQUEST_BODY_BYTES).fill(97)]);
    const text = await readBoundedRequestBody(req);
    expect(text.length).toBe(MAX_REQUEST_BODY_BYTES);
    expect(req.body?.locked).toBe(false);
  });
  const lengths: Record<string, string>[] = [
    {},
    { "content-length": "1" },
    { "content-length": "invalid" },
  ];
  it.each(lengths)(
    "cannot bypass the actual-byte limit with missing or lying length %j",
    async (headers) => {
      const { req, onCancel } = request(
        [new Uint8Array(MAX_REQUEST_BODY_BYTES - 1), new Uint8Array(2)],
        headers,
      );
      await expect(readBoundedRequestBody(req)).rejects.toBeInstanceOf(
        BodyTooLargeError,
      );
      expect(onCancel).toHaveBeenCalledOnce();
      expect(req.body?.locked).toBe(false);
    },
  );
  it("counts encoded bytes rather than decoded character count", async () => {
    const { req } = request([new TextEncoder().encode("é".repeat(1_000_001))]);
    await expect(readBoundedRequestBody(req)).rejects.toMatchObject({
      code: "body_too_large",
      status: 413,
    });
  });
  it("rejects an oversized declared length before pulling and does not await an uncooperative cancel", async () => {
    const onCancel = vi.fn(() => new Promise<void>(() => {}));
    const { req, pull } = request(
      [],
      { "content-length": "2000001" },
      onCancel,
    );
    await expect(readBoundedRequestBody(req)).rejects.toBeInstanceOf(
      BodyTooLargeError,
    );
    expect(pull).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(req.body?.locked).toBe(false);
  });
  it("releases the reader on a stream failure and handles an empty body", async () => {
    const req = new Request("http://example.test/api/upload", {
      method: "POST",
      body: new ReadableStream(
        {
          pull(controller) {
            controller.error(Error("synthetic stream failure"));
          },
        },
        { highWaterMark: 0 },
      ),
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    await expect(readBoundedRequestBody(req)).rejects.toThrow(
      "synthetic stream failure",
    );
    expect(req.body?.locked).toBe(false);
    expect(
      await readBoundedRequestBody(
        new Request("http://example.test/api/upload", { method: "POST" }),
      ),
    ).toBe("");
  });
});
