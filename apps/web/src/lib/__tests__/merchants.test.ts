import { describe, expect, it } from "vitest";

import { resolveMerchantIcon } from "../merchants";

const id = (text: string | null) => resolveMerchantIcon(text)?.id ?? null;

describe("resolveMerchantIcon", () => {
  it.each([
    ["Netflix", "netflix"],
    ["pago SPOTIFY familiar", "spotify"],
    ["Cuota Nu", "nu"],
    ["Addi - zapatos", "addi"],
    ["Claude Pro", "claude"],
    ["OpenAI API", "openai"],
    ["Bodytech mensualidad", "bodytech"],
    ["Uber Eats cena", "ubereats"],
    ["uber al aeropuerto", "uber"],
    ["DiDi", "didi"],
    ["Amazon Prime", "amazon"],
    ["Google One", "google"],
    ["iCloud+", "icloud"],
    ["Figma, plan anual", "figma"],
    ["Adobe", "adobe"],
    ["Claro móvil", "claro"],
    ["Plan Claro", "claro"],
  ])("knows %s", (text, expected) => expect(id(text)).toBe(expected));

  it.each(["Menú del día", "Numeración", "Uberlandia", "Maximiliano", "Claridad", "Vestido azul claro", "", "  ", null])(
    "does not find a brand inside %s",
    (text) => expect(id(text)).toBeNull(),
  );

  it("tells a subscription from a one-off shop", () => {
    expect(resolveMerchantIcon("Netflix")?.subscription).toBe(true);
    expect(resolveMerchantIcon("Uber")?.subscription).toBe(false);
  });
});
