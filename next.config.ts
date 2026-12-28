import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api": ["./seed/**/*"],
  },
};

export default nextConfig;
