import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const personal = readFileSync(join(process.cwd(), "src/app/personal.css"), "utf8");
const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");

const uncommented = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first rule whose selector is exactly this. */
function declarations(selector: string): Record<string, string> {
  const source = uncommented(css);
  const start = source.indexOf(`${selector} {`);
  expect(start, `no rule for ${selector}`).toBeGreaterThan(-1);
  const body = source.slice(source.indexOf("{", start) + 1, source.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.replace(/\s+/g, " ").trim(),
    ]),
  );
}

const light = declarations(":root");
const systemDark = declarations(':root:not([data-theme="light"])');
const chosenDark = declarations(':root[data-theme="dark"]');
const THEMES = [["light", light], ["dark", chosenDark]] as const;

/** Token, light, dark. The table in docs/design-system.md §4. */
const PALETTE = [
  ["--bg", "#F5F5F7", "#0B0B0D"],
  ["--surface", "#FFFFFF", "#1C1C1E"],
  ["--surface-sunken", "#EFEFF2", "#141416"],
  ["--border", "rgb(0 0 0 / 0.07)", "rgb(255 255 255 / 0.08)"],
  ["--outline", "#7F7F85", "#7C7C82"],
  ["--text", "#1D1D1F", "#F5F5F7"],
  ["--text-muted", "#66666B", "#A1A1A6"],
  ["--brand", "#0F766E", "#2DD4BF"],
  ["--brand-contrast", "#FFFFFF", "#0B0B0D"],
  ["--brand-pressed", "#0B5B55", "#14B8A6"],
  ["--brand-tint", "#E1F2F0", "#12332F"],
  ["--income", "#137333", "#4ADE80"],
  ["--expense", "#1D1D1F", "#F5F5F7"],
  ["--savings", "#1D4ED8", "#60A5FA"],
  ["--debt", "#9333B0", "#D58CF0"],
  ["--private", "#66666B", "#A1A1A6"],
  ["--danger", "#B91C1C", "#F87171"],
  ["--warning", "#8A5300", "#FBBF24"],
  ["--success", "#137333", "#4ADE80"],
  ["--chart-neutral", "#C9C9CF", "#48484C"],
  ["--glass", "rgb(255 255 255 / 0.72)", "rgb(28 28 30 / 0.72)"],
  ["--card-shadow", "0 1px 2px rgb(0 0 0 / 0.03), 0 8px 24px rgb(0 0 0 / 0.05)", "none"],
  ["color-scheme", "light", "dark"],
] as const;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Every .tsx under src/, so class usage can be checked against the tokens. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("design tokens", () => {
  it.each(PALETTE)("uses the approved %s", (token, inLight, inDark) => {
    expect(light[token]).toBe(inLight);
    expect(chosenDark[token]).toBe(inDark);
  });

  it("looks the same whether dark comes from the system or the choice in settings", () => {
    expect(systemDark).toEqual(chosenDark);
  });

  it.each(THEMES)("is readable in %s", (_, theme) => {
    const expectContrast = (ink: string, surface: string, minimum: number) =>
      expect(contrast(theme[ink], theme[surface]), `${ink} on ${surface}`).toBeGreaterThanOrEqual(
        minimum,
      );
    for (const surface of ["--bg", "--surface", "--surface-sunken"]) {
      for (const ink of [
        "--text", "--text-muted", "--brand", "--income", "--expense", "--savings", "--debt",
        "--danger", "--warning", "--success",
      ]) {
        expectContrast(ink, surface, 4.5);
      }
      // WCAG 1.4.11: the edge of a control must be findable.
      expectContrast("--outline", surface, 3);
    }
    expectContrast("--brand", "--brand-tint", 4.5);
    for (const fill of ["--brand", "--brand-pressed", "--danger"]) {
      expectContrast("--brand-contrast", fill, 4.5);
    }
  });

  it("defines a token for every semantic color class the components use", () => {
    // Tailwind emits nothing for a class whose token does not exist, so the
    // element silently loses that colour and no other test notices. This is
    // how `bg-brand-pressed` and `bg-brand-tint` shipped dead.
    const SEMANTIC = /\b(?:bg|text|border|fill|stroke)-((?:brand|surface|outline|private|income|expense|savings|debt|danger|warning|success)(?:-[a-z]+)*)\b/g;

    const missing = new Set<string>();
    for (const file of sourceFiles(join(process.cwd(), "src"))) {
      const source = readFileSync(file, "utf8");
      for (const [, token] of source.matchAll(SEMANTIC)) {
        if (!css.includes(`--color-${token}:`)) missing.add(token);
      }
    }

    expect([...missing].sort()).toEqual([]);
  });

  it("keeps the sunken surface distinct from the background in dark mode", () => {
    // A sunken panel painted the same colour as the page behind it is an
    // invisible panel. They were identical until the design caught it.
    expect(chosenDark["--surface-sunken"]).not.toBe(chosenDark["--bg"]);
  });

  it("never uses 100vh", () => {
    // iOS Safari: 100vh excludes the toolbar, so full-height screens get clipped.
    expect(css).not.toMatch(/\b100vh\b/);
    expect(css).toContain("100dvh");
  });

  it("pads for the safe area", () => {
    expect(css).toContain("safe-area-inset-bottom");
  });

  it("sets a 16px minimum on inputs so iOS does not zoom on focus", () => {
    expect(css).toMatch(/input[\s\S]*font-size:\s*16px/);
  });

  it("uses tabular numerals for money", () => {
    expect(css).toContain("tabular-nums");
  });
});

describe("the personal space", () => {
  it("is loaded by the app", () => {
    expect(css).toContain('@import "./personal.css"');
  });

  it("defines no color of its own", () => {
    const defined = [...uncommented(personal).matchAll(/(?:^|[{;\s])(--[\w-]+|color-scheme)\s*:/g)];
    expect(defined.map(([, name]) => name)).toEqual(["--ease"]);
  });

  it("never reaches the family space", () => {
    const selectors = uncommented(personal)
      .match(/[^{};]+(?=\{)/g)!
      .map((s) => s.trim())
      .filter((s) => !s.startsWith("@") && !/^(from|to|\d+%)$/.test(s));
    expect(selectors.filter((s) => !s.includes('[data-space="personal"]'))).toEqual([]);
  });
});

describe("document", () => {
  it("opens on the same background as the app", () => {
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), "public/manifest.webmanifest"), "utf8"),
    );
    expect(manifest.background_color).toBe(light["--bg"]);
    expect(manifest.theme_color).toBe(light["--brand"]);
  });

  it("declares Spanish as the page language", () => {
    expect(layout).toContain('lang="es-CO"');
  });

  it("opts into the full viewport so safe-area insets resolve", () => {
    expect(layout).toContain("viewport-fit");
  });
});
