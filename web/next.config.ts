import type { NextConfig } from "next";

// The Fastify backend (Whoop + Claude) runs separately; see ../README.md.
const API_URL = process.env.API_URL ?? "http://localhost:3000";

const nextConfig: NextConfig = {
  // Fragments UI ships modern JS/SCSS that Next needs to compile.
  transpilePackages: ["@fragments-sdk/ui"],
  // The browser only talks to Next; /api/* is proxied to Fastify, so no CORS is needed.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
