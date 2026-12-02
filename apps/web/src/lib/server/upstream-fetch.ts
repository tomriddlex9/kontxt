import "server-only";
import { traceUpstream } from "./tracing";
/** Explicit upstream boundary: trace safe metadata and isolate development fixtures. */
export async function upstreamFetch(input: string, init: RequestInit = {}) {
  return traceUpstream(input, init, async (headers) => {
    const flag = "NEXT_PUBLIC_MOCKS";
    if (process.env.NEXT_PUBLIC_MOCKS === "on" || process.env[flag] === "on") {
      if (process.env.NODE_ENV !== "development")
        throw new Error("Fixture services are disabled outside development.");
      const { fixtureFetch } = await import("@/mocks/fixture-fetch");
      return fixtureFetch(input, { ...init, headers });
    }
    return fetch(input, { ...init, headers });
  });
}
