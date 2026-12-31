import type { NextConfig } from "next";

// Next's inline scripts carry no nonce: giving them one would make every page
// dynamic. Only development evaluates code, to reload what changed.
const scripts =
  process.env.NODE_ENV === "development"
    ? "'self' 'unsafe-inline' 'unsafe-eval'"
    : "'self' 'unsafe-inline'";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scripts}`,
  "style-src 'self' 'unsafe-inline'",
  // Profile photos are data: URLs, and blob: while they are being resized.
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Devices ask for these by themselves or kept them from an earlier install.
const oldIcons = {
  "/apple-touch-icon.png": "/orbit-apple-touch.png",
  "/apple-touch-icon-precomposed.png": "/orbit-apple-touch.png",
  "/icon-192.png": "/orbit-192.png",
  "/icon-512.png": "/orbit-512.png",
  "/icon-maskable.png": "/orbit-maskable.png",
};

const nextConfig: NextConfig = {
  rewrites: async () =>
    Object.entries(oldIcons).map(([source, destination]) => ({ source, destination })),
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
    // The version is in the address, so what is behind it never changes.
    ...["/repdb/:path*", "/travel/:path*"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    })),
  ],
};

export default nextConfig;
