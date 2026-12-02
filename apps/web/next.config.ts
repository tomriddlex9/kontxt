import type { NextConfig } from "next";
if (
  process.env.NODE_ENV === "production" &&
  process.env.NEXT_PUBLIC_MOCKS === "on"
)
  throw new Error("MSW fixture mode cannot be built for production.");
const config: NextConfig = {
  distDir: process.env.NEXT_BUILD_DIR ?? ".next",
  reactStrictMode: true,
  logging: { incomingRequests: false },
  poweredByHeader: false,
  output: "standalone",
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
