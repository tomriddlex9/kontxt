import { PreviewTokenSchema } from "@/lib/contracts/schemas";
import { withRequestTrace, activeTraceId } from "@/lib/server/tracing";
import { upstreamFetch } from "@/lib/server/upstream-fetch";
import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/server/logger";
import { cookies } from "next/headers";
import { publicOrigin } from "@/lib/server/public-origin";
import { studioUrl } from "@/lib/server/studio";
export const runtime = "nodejs";
const mutating = new Set(["POST", "PUT", "PATCH", "DELETE"]);
async function proxyRequest(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const started = Date.now();
  const traceId = activeTraceId() ?? crypto.randomUUID();
  const segments = (await params).path;
  if (
    !segments.length ||
    segments.some(
      (segment) =>
        !segment ||
        /[\\/\s?#%\u0000-\u001f\u007f]/.test(segment) ||
        segment === "." ||
        segment === "..",
    )
  )
    return NextResponse.json(
      { code: "invalid_path", message: "This API path is invalid." },
      { status: 400 },
    );
  const path = segments.join("/");
  const origin = publicOrigin(req);
  if (
    mutating.has(req.method) &&
    (!origin || req.headers.get("origin") !== origin.origin)
  )
    return NextResponse.json(
      {
        code: "invalid_origin",
        message:
          "Request origin did not match. Refresh the page and try again.",
      },
      { status: 403 },
    );
  if (
    path === "auth/preview" ||
    path.startsWith("internal/") ||
    path === "oauth" ||
    path.startsWith("oauth/")
  )
    return NextResponse.json(
      {
        code: "server_only",
        message: "This operation is available only to the application server.",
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
    const runtimeCatalog = path === "runtime/contexts";
    if (runtimeCatalog && req.method !== "GET")
      return NextResponse.json(
        {
          code: "method_not_allowed",
          message: "Read the runtime catalog with GET.",
        },
        { status: 405 },
      );
    const isRuntime =
      runtimeCatalog ||
      path === "ask" ||
      /^contexts\/[^/]+:(run|resolve)$/.test(path);
    let requestBody = mutating.has(req.method) ? await req.text() : undefined;
    if (isRuntime) {
      if (!token)
        return NextResponse.json(
          { code: "unauthenticated", message: "Sign in to ask a question." },
          { status: 401 },
        );
      const auth = await upstreamFetch(`${studioUrl()}/v1/auth/me`, {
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
      if (typeof identity.access_token !== "string")
        return NextResponse.json(
          {
            code: "password_change_required",
            message: "Change your password before asking a question.",
          },
          { status: 403 },
        );
      let credential = PreviewTokenSchema.parse({
        access_token: identity.access_token,
      }).access_token;
      if (!runtimeCatalog) {
        let payload: Record<string, unknown>;
        try {
          const value = JSON.parse(requestBody ?? "{}");
          if (!value || typeof value !== "object" || Array.isArray(value))
            throw new Error();
          payload = value;
        } catch {
          return NextResponse.json(
            {
              code: "invalid_request",
              message: "Send a question or structured inputs as JSON.",
            },
            { status: 400 },
          );
        }
        if ("preview_as" in payload) {
          const employeeId = payload.preview_as;
          delete payload.preview_as;
          if (typeof employeeId !== "string" || !employeeId)
            return NextResponse.json(
              {
                code: "invalid_preview",
                message: "Choose a person before previewing.",
              },
              { status: 400 },
            );
          if (payload.mode && payload.mode !== "live")
            return NextResponse.json(
              {
                code: "preview_live_only",
                message: "Stop previewing before running working-copy tests.",
              },
              { status: 403 },
            );
          const grant = await upstreamFetch(`${studioUrl()}/v1/auth/preview`, {
            method: "POST",
            headers,
            body: JSON.stringify({ employeeId }),
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
          });
          if (!grant.ok)
            return NextResponse.json(await grant.json(), {
              status: grant.status,
            });
          credential = PreviewTokenSchema.parse(
            await grant.json(),
          ).access_token;
          payload.mode = "live";
        }
        requestBody = JSON.stringify(payload);
      }
      headers.set("authorization", `Bearer ${credential}`);
    }
    const base = isRuntime
      ? process.env.ORCHESTRATOR_URL || "http://localhost:18080"
      : studioUrl();
    const url = `${base}/v1/${runtimeCatalog ? "contexts" : path}${runtimeCatalog ? "" : req.nextUrl.search}`;
    const response = await upstreamFetch(url, {
      method: req.method,
      headers,
      body: requestBody,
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
    if (data && typeof data === "object" && !Array.isArray(data)) {
      delete data.access_token;
      if (path !== "auth/login") delete data.session_token;
    }
    const result = NextResponse.json(data, { status: response.status });
    if (path === "auth/login" && response.ok) {
      result.cookies.set("cs_session", data.session_token, {
        httpOnly: true,
        sameSite: "lax",
        secure: origin?.protocol === "https:",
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
async function proxy(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return withRequestTrace(req, () => proxyRequest(req, ctx));
}
export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
};
