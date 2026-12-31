import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The version is in the address, so what is behind it never changes.
  headers: async () =>
    ["/repdb/:path*", "/travel/:path*"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    })),
};

export default nextConfig;
