import "server-only";

/** Same actual-byte limit as the Studio and runtime HTTP boundaries. */
export const MAX_REQUEST_BODY_BYTES = 2_000_000;
export class BodyTooLargeError extends Error {
  readonly status = 413;
  readonly code = "body_too_large";
  constructor() {
    super("The request body is too large. Reduce it and retry.");
    this.name = "BodyTooLargeError";
  }
}

function cancel(
  stream: ReadableStream<Uint8Array> | ReadableStreamDefaultReader<Uint8Array>,
) {
  // An uncooperative producer must not delay the error response indefinitely.
  void stream.cancel().catch(() => {});
}

/** Decode exactly as Request.text(), after counting and bounding the actual UTF-8 bytes. */
export async function readBoundedRequestBody(
  request: Request,
): Promise<string> {
  const declared = request.headers.get("content-length");
  if (
    declared &&
    /^\d+$/.test(declared) &&
    Number(declared) > MAX_REQUEST_BODY_BYTES
  ) {
    if (request.body) cancel(request.body);
    throw new BodyTooLargeError();
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  let buffer = new Uint8Array(0);
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > MAX_REQUEST_BODY_BYTES - received) {
        cancel(reader);
        throw new BodyTooLargeError();
      }
      if (!value.byteLength) continue;
      const size = received + value.byteLength;
      if (size > buffer.byteLength) {
        const expanded = new Uint8Array(
          Math.min(
            MAX_REQUEST_BODY_BYTES,
            Math.max(size, buffer.byteLength * 2, 16_384),
          ),
        );
        expanded.set(buffer.subarray(0, received));
        buffer = expanded;
      }
      buffer.set(value, received);
      received = size;
    }
    return new TextDecoder().decode(buffer.subarray(0, received));
  } finally {
    reader.releaseLock();
  }
}
