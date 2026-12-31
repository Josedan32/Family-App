import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";
import { metadata } from "../layout";

const manifest = JSON.parse(
  readFileSync(join(process.cwd(), "public/manifest.webmanifest"), "utf8"),
);

describe("manifest", () => {
  it("is installable as a standalone app", () => {
    expect(manifest.display).toBe("standalone");
    expect(manifest.name).toBe("Orbit");
    expect(manifest.start_url).toBe("/");
  });

  it("ships a maskable icon", () => {
    expect(
      manifest.icons.some((icon: { purpose?: string }) => icon.purpose?.includes("maskable")),
    ).toBe(true);
  });

  it("declares the brand theme color", () => {
    expect(manifest.theme_color).toBe("#0F766E");
  });
});

describe("icons", () => {
  const isShipped = (path: string) => existsSync(join(process.cwd(), "public", path));

  it("declares the iPhone icon at an address of its own", () => {
    expect(metadata.icons).toMatchObject({
      icon: { url: "/icon.svg" },
      apple: { url: "/orbit-apple-touch.png" },
    });
    expect(isShipped("/orbit-apple-touch.png")).toBe(true);
  });

  it("points the manifest at icons that exist", () => {
    for (const { src } of manifest.icons) expect(isShipped(src), src).toBe(true);
  });

  it("answers the old addresses with the new icons", async () => {
    const rewrites = (await nextConfig.rewrites!()) as { source: string; destination: string }[];
    expect(rewrites.map(({ source }) => source)).toEqual(
      expect.arrayContaining(["/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"]),
    );
    for (const { source, destination } of rewrites) {
      // A file left at the old address would win over the rewrite.
      expect(isShipped(source), source).toBe(false);
      expect(isShipped(destination), destination).toBe(true);
    }
  });
});

// The service worker's fetch handling is tested by behaviour in serviceWorker.test.ts.
