import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: process.env.VERCEL ? undefined : "standalone",
  serverExternalPackages: [
    "@prisma/client",
    "@huggingface/transformers",
    "onnxruntime-node",
    "@libsql/client",
    "@prisma/adapter-libsql",
  ],
  experimental: {
    optimizePackageImports: ["lucide-react"],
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
