import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Locale comes from a cookie / the profile (no URL prefix): see src/i18n/request.ts.
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  devIndicators: false,
  // `page.dev.tsx` (the /dev/ui gallery with sample data) is a route only in development; production builds
  // do not compile it at all, so no sample data reaches the deployed bundle.
  pageExtensions: process.env.NODE_ENV === "production" ? ["tsx", "ts"] : ["dev.tsx", "dev.ts", "tsx", "ts"],
  // harfbuzzjs loads its own wasm next to its JS: keep it (and pdf-lib) as real node_modules, not bundled.
  serverExternalPackages: ["pdf-lib", "harfbuzzjs"],
  // fonts and the hb-subset wasm are read from node_modules at runtime; make sure deployments ship them
  outputFileTracingIncludes: {
    // keys are globs: "[id]" must be escaped, or it is a character class and matches nothing
    "/api/receipts/\\[id\\]/pdf": [
      "./node_modules/@fontsource/inter/files/inter-latin-{400,600}-normal.woff",
      "./node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-{400,700}-normal.woff",
      "./node_modules/harfbuzzjs/dist/harfbuzz{,-subset}.wasm",
    ],
  },
};

export default withNextIntl(nextConfig);
