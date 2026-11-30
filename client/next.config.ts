import type { NextConfig } from "next";

// The demo keeps all operational data in the browser (localStorage), so every
// app route is a client-rendered screen. Cache Components / partial prefetching
// bring no benefit here and are left disabled to keep prerendering simple.
const nextConfig: NextConfig = {
  reactStrictMode: true,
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
