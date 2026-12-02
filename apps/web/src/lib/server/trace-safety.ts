const segments = new Set([
  "api",
  "v1",
  "v2",
  "sources",
  "source-scopes",
  "auth",
  "login",
  "logout",
  "me",
  "change-password",
  "contexts",
  "versions",
  "ask",
  "assemble",
  "knowledge",
  "data",
  "data-products",
  "glossary",
  "bindings",
  "inbox",
  "runs",
  "agent-runs",
  "events",
  "settings",
  "admin",
  "users",
  "health",
  "audit",
  "approvals",
  "proposals",
  "access",
  "readiness",
  "describe",
  "logic",
  "test",
  "publish",
  "feedback",
  "subscribe",
  "exceptions",
  "egress",
]);
export function safeRoute(path: string): string {
  return path
    .split("?")[0]
    .split("/")
    .map((segment) => {
      if (!segment) return "";
      const [base, action] = segment.split(":");
      const key = segments.has(base) || /^\[.*\]$/.test(base) ? base : "{id}";
      return action
        ? `${key}:${["run", "resolve", "clone", "retire", "working-copy", "submit", "publish", "decide", "accept", "reject", "upgrade", "done", "disable"].includes(action) ? action : "{action}"}`
        : key;
    })
    .join("/");
}
export function safeSpanAttributes(
  attributes: Record<string, unknown>,
): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  for (const key of [
    "http.request.method",
    "http.method",
    "http.response.status_code",
    "http.status_code",
    "server.address",
    "server.port",
    "app.operation",
  ]) {
    const value = attributes[key];
    if (["string", "number", "boolean"].includes(typeof value))
      safe[key] = value as string | number | boolean;
  }
  if (typeof attributes["http.route"] === "string")
    safe["http.route"] = safeRoute(attributes["http.route"] as string);
  return safe;
}
