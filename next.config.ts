import type { NextConfig } from "next";

const config: NextConfig = {
  // Keeps Next.js from writing notes for coding agents into the repo.
  agentRules: false,
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"],
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["pg"],
  turbopack: { root: import.meta.dirname },
};

export default config;
