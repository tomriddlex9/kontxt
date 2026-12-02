import type { NextRequest } from "next/server";

function parseOrigin(value: string): URL | undefined {
  if (
    value !== value.trim() ||
    /[\s\\?#@]/.test(value) ||
    !/^https?:\/\/[^/]+\/?$/i.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return;
    return url;
  } catch {
    return;
  }
}

/** APP_ORIGIN is the deployment authority. Otherwise use Host, never forwarded host/protocol headers. */
export function publicOrigin(
  request: Pick<NextRequest, "headers" | "nextUrl">,
  configured = process.env.APP_ORIGIN,
): URL | undefined {
  if (configured) return parseOrigin(configured);
  const authority = request.headers.get("host");
  if (!authority || /[\s\\/?#@,%]/.test(authority)) return;
  return parseOrigin(`${request.nextUrl.protocol}//${authority}`);
}
