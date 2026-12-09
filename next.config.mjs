/** @type {import('next').NextConfig} */
const nextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Docker builds opt into the standalone output (small runner image with
  // its own server.js); host builds leave this off so `next start` and the
  // existing verification workflow are unaffected.
  output: process.env.NEXT_BUILD_STANDALONE === "1" ? "standalone" : undefined,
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
