import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const PASSWORD = "correct-horse-battery";

export async function register(page: Page, email: string, name: string) {
  await page.goto("/registro", { waitUntil: "networkidle" });
  // Until the page wakes up it forgets what is typed.
  await expect(async () => {
    await page.getByLabel("Correo").fill(email);
    await page.getByLabel("Nombre").fill(name);
    await page.getByLabel("Contraseña").fill(PASSWORD);
    await expect(page.getByText("Contraseña segura")).toBeVisible({ timeout: 1000 });
    await expect(page.getByLabel("Correo")).toHaveValue(email, { timeout: 100 });
  }).toPass();
  await page.getByRole("button", { name: "Registrarme" }).click();
}

/** Registers someone and creates their household: the welcome comes next. */
export async function joinHousehold(page: Page, email: string) {
  await register(page, email, "Prueba");
  await page.getByLabel("Nombre del hogar").fill("Hogar de prueba");
  await page.getByRole("button", { name: "Crear" }).click();
  await expect(page.getByRole("heading", { name: "¿Qué quieres tener en Orbit?" })).toBeVisible();
}

/** A new account meets the welcome before anything else. */
export async function skipWelcome(page: Page) {
  await page.getByRole("button", { name: "Saltar" }).click();
}

/** The same, with every module and without the tour. */
export async function join(page: Page, email: string) {
  await joinHousehold(page, email);
  await skipWelcome(page);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  // The new household is still taking the page home, which can cut this short.
  await expect(async () => {
    await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  }).toPass();
}

/** Where the phone bar takes the place of the sidebar. */
export const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

/** To a module of the personal space, through the button of its group. */
export async function openModule(page: Page, group: string, module: string) {
  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  const button = menu.getByRole("button", { name: group });
  if (onPhone(page)) {
    await button.click();
    const sheet = page.getByRole("dialog", { name: group });
    await sheet.getByRole("link", { name: module }).click();
    await expect(sheet).toHaveCount(0);
    return;
  }
  if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
  await menu.getByRole("link", { name: module }).click();
}

/** At every width, in both themes; then back to the size it had. */
export async function expectSound(page: Page, widths = [360, 430, 768, 1280, 1440]) {
  const size = page.viewportSize()!;
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const [content, room] = await page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.clientWidth,
    ]);
    expect(content, `horizontal overflow at ${width}px on ${page.url()}`).toBeLessThanOrEqual(room);
  }
  await page.setViewportSize(size);
  await page.mouse.move(0, 0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await page.waitForTimeout(400);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const found: [string, string[]][] = [];
    for (const { id, nodes } of violations) {
      const bad: string[] = [];
      for (const { html, target } of nodes) {
        // What scrolls inside an editor is reached with its own cursor, and a
        // heading without words is one the person has not written yet.
        const written = ["scrollable-region-focusable", "empty-table-header"].includes(id) && await page.evaluate(
          (at) => document.querySelector(at)?.closest("[contenteditable=true]") != null, String(target[0]),
        );
        if (!written) bad.push(html);
      }
      if (bad.length) found.push([id, bad]);
    }
    expect(found, theme).toEqual([]);
  }
}
