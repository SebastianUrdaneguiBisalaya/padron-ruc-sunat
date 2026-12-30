import type { NextConfig } from "next";
import path from "node:path";

/** Shows the page of an address that does not exist, in the language of its URL. */
const notFound = (source: string) => [
  {
    source,
    has: [{ type: "query" as const, key: "lang", value: "es" }],
    destination: "/es/not-found",
  },
  { source, destination: "/en/not-found" },
];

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
    // One segment would match the language, so it is checked before the dynamic routes.
    // The languages stay out: the home page arrives here as one of them.
    afterFiles: notFound("/:path((?!(?:en|es|_next)$)[^/]+)"),
    fallback: notFound("/:path*"),
  }),
};

export default nextConfig;
