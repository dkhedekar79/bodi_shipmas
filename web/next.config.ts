import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The old guest playground and setup wizard became the dashboard and onboarding.
  async redirects() {
    return [
      { source: "/focus", destination: "/dashboard", permanent: false },
      { source: "/setup", destination: "/onboarding", permanent: false },
    ];
  },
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
