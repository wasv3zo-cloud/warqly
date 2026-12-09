import type { NextConfig } from "next";

// `npm run export` sets STATIC_EXPORT=1 to produce a plain static site in out/.
const isStatic = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = isStatic
  ? { output: "export", trailingSlash: true, images: { unoptimized: true } }
  : {};

export default nextConfig;
