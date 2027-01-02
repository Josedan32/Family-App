import { expect, test, type Page } from "@playwright/test";

import { join, onPhone } from "./helpers";

/** Where the focus is, by the name a screen reader says. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement as HTMLElement | null;
    return at?.getAttribute("aria-label")
      || (at as HTMLInputElement | null)?.labels?.[0]?.textContent
      || at?.textContent?.replace(/\s+/g, " ").trim()
      || at?.tagName
      || "";
  });

/** Goes on with Tab until `name` has the focus, which also proves it can be reached. */
async function reach(page: Page, name: string, key = "Tab") {
  const seen: string[] = [];
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press(key);
    const now = await focused(page);
    if (now === name) {
      const outlined = await page.evaluate(() => {
        const at = document.activeElement!;
        const around = at.closest("label");
        return [at, around].some((one) => one && getComputedStyle(one).outlineStyle !== "none")
          || at.matches("input, textarea, [contenteditable]");
      });
      expect(outlined, `${now} shows the focus`).toBe(true);
      return;
    }
    seen.push(now);
  }
  throw new Error(`Never reached ${name}: ${seen.join(" | ")}`);
}

test("the pages are used with nothing but the keyboard", async ({ page }, info) => {
  test.skip(onPhone(page), "A phone has no keyboard of its own");
  test.setTimeout(90_000);
  await join(page, `keys-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/personal/notas", { waitUntil: "networkidle" });

  await reach(page, "Nueva área");
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await reach(page, "Nombre");
  await page.keyboard.type("Recetas");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Recetas" })).toBeVisible();

  await reach(page, "Página nueva en Recetas");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.type("Pan");
  await page.keyboard.press("Enter");
  const body = page.getByRole("textbox", { name: "Texto de la página" });
  await expect(body).toBeFocused();
  await page.keyboard.type("Con ");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("harina");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Enter");

  await page.keyboard.type("/casillas");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Comprar levadura");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hornear");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("checkbox", { name: "Hornear" })).toBeChecked();

  // The options of the block, and back to the text.
  await page.keyboard.press("Control+/");
  const options = page.getByRole("menu", { name: "Opciones del bloque" });
  await expect(options.getByRole("menuitem", { name: "Convertir en" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(body).toBeFocused();
  await page.keyboard.press("Control+Shift+ArrowUp");
  await expect(page.getByRole("checkbox").first()).toHaveAccessibleName("Hornear");

  // Some words, with the bar that appears over them.
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Enlace" }).getByRole("textbox")).toBeFocused();
  await page.keyboard.type("curso.example");
  await page.keyboard.press("Enter");
  await expect(body.getByRole("link", { name: "Hornear" })).toBeVisible();
  await expect(page.locator("[data-save]")).toHaveText("Guardado");

  // Leaving a list does not change it.
  await reach(page, "Opciones de la página", "Shift+Tab");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Título" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.type("Masa madre");
  await expect(page.locator("[data-save]")).toHaveText("Guardado");

  // The tree: a branch is closed and opened with the arrows, and a page moved with its menu.
  await reach(page, "Opciones de Masa madre", "Shift+Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  const move = page.getByRole("dialog", { name: "Mover a" });
  await expect(move.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(move.getByRole("button", { name: "Recetas" }).first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(move).toBeHidden();
  await expect(page.getByText("Página movida")).toBeVisible();

  await reach(page, "Opciones de Masa madre", "Shift+Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-note]", { hasText: "Masa madre" })).toHaveCount(0);
  await reach(page, "Deshacer");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-note]", { hasText: "Masa madre" })).toBeVisible();
});
