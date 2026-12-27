import type { NextConfig } from "next";

const config: NextConfig = {
  // Keeps Next.js from writing notes for coding agents into the repo.
  agentRules: false,
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"],
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["pg"],
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Talk needs the microphone on this site only.
        { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=()" },
      ],
    }];
  },
};

export default config;
