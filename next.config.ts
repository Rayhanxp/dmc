import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ["pdf-lib", "@pdf-lib/fontkit"],
  // fonts are read from node_modules at runtime; make sure deployments ship them
  outputFileTracingIncludes: {
    "/api/receipts/[id]/pdf": ["./node_modules/@fontsource/inter/files/inter-latin-{400,600}-normal.woff", "./node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-{400,700}-normal.woff"],
  },
};

export default nextConfig;
