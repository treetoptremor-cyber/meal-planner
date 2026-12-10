import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Stop Next.js from writing agent instructions (AGENTS.md) into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // PGlite ships WASM files that must be loaded from node_modules, not bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
