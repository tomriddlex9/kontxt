import { upstreamFetch } from "@/lib/server/upstream-fetch";
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ApiError } from "@/lib/api/client";
import type { AppUser, Bootstrap } from "@/lib/api/models";
export const studioUrl = () =>
  process.env.STUDIO_API_URL || "http://localhost:18000";
export async function session() {
  const token = (await cookies()).get("cs_session")?.value;
  if (!token) return null;
  try {
    const res = await upstreamFetch(`${studioUrl()}/v1/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return {
      ...((await res.json()) as { user: AppUser; access_token: string }),
      token,
    };
  } catch {
    return null;
  }
}
export async function requireSession() {
  const value = await session();
  if (!value) redirect("/login");
  if (value.user.mustChangePassword) redirect("/change-password");
  return value;
}
export async function studioGet<T>(path: string): Promise<T> {
  const auth = await requireSession();
  const res = await upstreamFetch(`${studioUrl()}/v1${path}`, {
    headers: { authorization: `Bearer ${auth.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok)
    throw new ApiError(
      res.status === 404 ? "not_found" : "service_error",
      `Studio could not load this page (${res.status}). Retry or contact an administrator.`,
      undefined,
      res.status,
    );
  return res.json() as Promise<T>;
}
export const bootstrap = () => studioGet<Bootstrap>("/bootstrap");
export { canAccess } from "@/lib/permissions";
