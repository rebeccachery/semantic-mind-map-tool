import type { NextConfig } from "next";
import { securityHeaders } from "./lib/securityHeaders";

const nextConfig: NextConfig = {
  // Pin the workspace root so a stray lockfile in a parent directory isn't picked up.
  turbopack: {
    root: __dirname,
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders({
          dev: process.env.NODE_ENV === "development",
          // Vercel always serves HTTPS; local `next start` is plain HTTP.
          upgradeInsecure: process.env.VERCEL === "1",
        }),
      },
    ];
  },
};

export default nextConfig;
