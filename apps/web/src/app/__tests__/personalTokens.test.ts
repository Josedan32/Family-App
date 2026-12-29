import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/personal.css"), "utf8");
const globals = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** The declarations of the first rule whose selector is exactly this. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `no rule for ${selector}`).toBeGreaterThan(-1);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
  );
}

const light = tokens('[data-space="personal"]');
const systemDark = tokens(':root:not([data-theme="light"]) [data-space="personal"]');
const explicitDark = tokens(':root[data-theme="dark"] [data-space="personal"]');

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

describe("personal space tokens", () => {
  it("is loaded by the app", () => {
    expect(globals).toContain('@import "./personal.css"');
  });

  it("uses the approved palette", () => {
    expect(light).toMatchObject({
      "--bg": "#F5F5F7", "--surface": "#FFFFFF", "--surface-sunken": "#EFEFF2",
      "--border": "rgb(0 0 0 / 0.07)", "--text": "#1D1D1F", "--text-muted": "#66666B",
      "--brand": "#C2410C", "--brand-contrast": "#FFFFFF",
    });
    expect(explicitDark).toMatchObject({
      "--bg": "#0B0B0D", "--surface": "#1C1C1E", "--surface-sunken": "#141416",
      "--border": "rgb(255 255 255 / 0.08)", "--text": "#F5F5F7", "--text-muted": "#A1A1A6",
      "--brand": "#FF8A5C", "--brand-contrast": "#1C1C1E",
    });
  });

  it("looks the same whether dark comes from the system or the toggle", () => {
    expect(systemDark).toEqual(explicitDark);
  });

  it.each([["light", light], ["dark", explicitDark]])("is readable in %s", (_, theme) => {
    for (const surface of ["--bg", "--surface", "--surface-sunken"]) {
      for (const ink of ["--text", "--text-muted", "--brand"]) {
        expect(contrast(theme[ink], theme[surface]), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      // WCAG 1.4.11: the edge of a control must be findable.
      expect(contrast(theme["--outline"], theme[surface]), `outline on ${surface}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(theme["--brand-contrast"], theme["--brand"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme["--brand"], theme["--brand-tint"])).toBeGreaterThanOrEqual(4.5);
  });

  it.each([["light", light], ["dark", explicitDark]])("keeps one accent in %s", (_, theme) => {
    expect(theme["--income"]).toBe(theme["--text"]);
    expect(theme["--expense"]).toBe(theme["--text"]);
    expect(theme["--danger"]).toBe(theme["--brand"]);
  });

  it("never reaches the family space", () => {
    const selectors = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .match(/[^{};]+(?=\{)/g)!
      .map((s) => s.trim())
      .filter((s) => !s.startsWith("@") && !/^(from|to|\d+%)$/.test(s));
    expect(selectors.filter((s) => !s.includes('[data-space="personal"]'))).toEqual([]);
  });
});
