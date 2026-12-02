export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerTracing } = await import("./lib/server/otel");
    registerTracing();
  }
  const fixtureFlag = "NEXT_PUBLIC_MOCKS";
  if (
    process.env.NEXT_PUBLIC_MOCKS === "on" ||
    process.env[fixtureFlag] === "on"
  ) {
    if (process.env.NODE_ENV !== "development")
      throw new Error(
        "MSW fixture mode is restricted to development. Disable NEXT_PUBLIC_MOCKS before production startup.",
      );
    if (process.env.NEXT_RUNTIME === "nodejs") {
      const { server } = await import("./mocks/server");
      server.listen({ onUnhandledRequest: "bypass" });
    }
  }
}
