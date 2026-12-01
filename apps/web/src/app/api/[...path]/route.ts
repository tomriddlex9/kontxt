import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/server/logger";
import { cookies } from "next/headers";
import { studioUrl } from "@/lib/server/studio";
export const runtime = "nodejs";
const mutating = new Set(["POST", "PUT", "PATCH", "DELETE"]);
async function proxy(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const started = Date.now();
  const traceId = crypto.randomUUID();
  const path = (await params).path.join("/");
  if (
    mutating.has(req.method) &&
    req.headers.get("origin") !== req.nextUrl.origin
  )
    return NextResponse.json(
      {
        code: "invalid_origin",
        message:
          "Request origin did not match. Refresh the page and try again.",
      },
      { status: 403 },
    );
  const jar = await cookies();
  const token = jar.get("cs_session")?.value;
  const headers = new Headers({
    "content-type": "application/json",
    "x-request-id": traceId,
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  const cursor = req.headers.get("last-event-id");
  if (cursor) headers.set("last-event-id", cursor);
  try {
    const isRuntime =
      path === "ask" || /^contexts\/[^/]+:(run|resolve)$/.test(path);
    if (isRuntime) {
      if (!token)
        return NextResponse.json(
          { code: "unauthenticated", message: "Sign in to ask a question." },
          { status: 401 },
        );
      const auth = await fetch(`${studioUrl()}/v1/auth/me`, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (!auth.ok)
        return NextResponse.json(
          {
            code: "unauthenticated",
            message: "Your session has expired. Sign in again.",
          },
          { status: 401 },
        );
      const identity = await auth.json();
      headers.set("authorization", `Bearer ${identity.access_token}`);
    }
    const base = isRuntime
      ? process.env.ORCHESTRATOR_URL || "http://localhost:18080"
      : studioUrl();
    const url = `${base}/v1/${path}${req.nextUrl.search}`;
    const response = await fetch(url, {
      method: req.method,
      headers,
      body: mutating.has(req.method) ? await req.text() : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(path.endsWith("/events") ? 120000 : 30000),
    });
    logger.info({
      service: "web",
      event: "upstream_request",
      trace_id: traceId,
      method: req.method,
      resource: path.split("/")[0],
      status: response.status,
      duration_ms: Date.now() - started,
    });
    if (response.headers.get("content-type")?.includes("text/event-stream"))
      return new NextResponse(response.body, {
        status: response.status,
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache, no-transform",
          "x-accel-buffering": "no",
        },
      });
    const data = await response.json().catch(() => ({
      code: "invalid_response",
      message: "The service returned an unreadable response. Please retry.",
      traceId,
    }));
    if (path === "auth/me") delete data.access_token;
    const result = NextResponse.json(data, { status: response.status });
    if (path === "auth/login" && response.ok) {
      result.cookies.set("cs_session", data.session_token, {
        httpOnly: true,
        sameSite: "lax",
        secure: !["localhost", "127.0.0.1", "[::1]"].includes(
          req.nextUrl.hostname,
        ),
        path: "/",
        maxAge: 60 * 60 * 12,
      });
      delete data.session_token;
      return NextResponse.json(
        { user: data.user },
        { status: response.status, headers: result.headers },
      );
    }
    if (path === "auth/logout" && response.ok)
      result.cookies.delete("cs_session");
    return result;
  } catch {
    logger.error({
      service: "web",
      event: "upstream_unavailable",
      trace_id: traceId,
      duration_ms: Date.now() - started,
    });
    return NextResponse.json(
      {
        code: "service_unavailable",
        message:
          "The service is unavailable. Check that local services are running and retry.",
        traceId,
      },
      { status: 503 },
    );
  }
}
export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
};
