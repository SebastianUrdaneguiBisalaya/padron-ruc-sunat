import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  transpilePackages: ["@peru-ruc-lookup/i18n", "@peru-ruc-lookup/ui"],
  turbopack: {
    root: path.join(import.meta.dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Each language is a static page. The public URL only has the query parameter.
  redirects: async () => [
    { source: "/es", destination: "/?lang=es", permanent: false },
    { source: "/en", destination: "/?lang=en", permanent: false },
  ],
  rewrites: async () => ({
    beforeFiles: [
      {
        source: "/",
        has: [{ type: "query", key: "lang", value: "es" }],
        destination: "/es",
      },
      { source: "/", destination: "/en" },
    ],
    afterFiles: [],
    fallback: [],
  }),
};

export default nextConfig;
