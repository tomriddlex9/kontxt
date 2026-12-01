export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public traceId?: string,
    public status = 500,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new ApiError(
      body.code ?? "request_failed",
      body.message ??
        body.error ??
        `Request failed (${res.status}). Retry or contact your administrator.`,
      body.traceId ?? body.trace_id,
      res.status,
    );
  return body as T;
}
export const json = (body: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body),
});
