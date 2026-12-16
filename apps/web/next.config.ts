import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // self-contained server for the Docker image (see Dockerfile)
  output: "standalone",
  // workspace packages ship TypeScript sources
  transpilePackages: ["@vps/types", "@vps/templates"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
