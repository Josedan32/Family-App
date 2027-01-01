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

test("the notes are used with nothing but the keyboard", async ({ page }, info) => {
  test.skip(onPhone(page), "A phone has no keyboard of its own");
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
  await expect(page.getByRole("heading", { level: 1, name: "Recetas" })).toBeVisible();

  await reach(page, "Nueva nota en esta área");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.type("Pan");
  await page.keyboard.press("Enter");
  const body = page.getByRole("textbox", { name: "Texto de la nota" });
  await expect(body).toBeFocused();
  await page.keyboard.type("Con ");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("harina");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Enter");

  // The bar comes before the paper, and gives the focus back to the text.
  await reach(page, "Casillas", "Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(body).toBeFocused();
  await page.keyboard.type("Comprar levadura");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hornear");
  await expect(page.locator("[data-save]")).toHaveText("Guardado");

  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("checkbox", { name: "Hornear" })).toBeChecked();

  // Leaving a list does not change it.
  await reach(page, "Opciones de la nota", "Shift+Tab");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Mover la nota" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "Opciones de la nota" })).toBeFocused();

  await page.keyboard.press("Enter");
  await reach(page, "Borrar nota");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-note]")).toHaveCount(0);
  await reach(page, "Deshacer");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-note]", { hasText: "Pan" })).toBeVisible();
  await expect(body).toContainText("Con harina");
});
