import { expect, test, type Page } from "@playwright/test";

import { expectSound, joinHousehold } from "./helpers";

const newcomer = (name: string) => `${name}-${Date.now()}-${test.info().project.name}@example.com`;
const step = (page: Page, name: string) => page.getByRole("dialog", { name });
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
/** On the card, as a finger would: the checkbox itself is not drawn. */
async function toggle(page: Page, name: string, checked: boolean) {
  const box = page.getByRole("checkbox", { name });
  await page.locator("label").filter({ has: box }).click();
  await expect(box).toBeChecked({ checked });
}
/** Real layout: the box has to be whole on the screen, whatever it points at. */
async function expectOnScreen(page: Page, name: string) {
  await expect(step(page, name)).toBeVisible();
  await expect(async () => {
    const box = (await step(page, name).boundingBox())!;
    const { width, height } = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  }).toPass();
}

test("a new account chooses its modules and tours only those", async ({ page }) => {
  const broken: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/.test(message.text())) broken.push(message.text());
  });
  await joinHousehold(page, newcomer("tour"));
  await expect(page).toHaveURL(/\/bienvenida$/);
  await expectSound(page, [360, 390, 768, 1440]);

  await toggle(page, "Gym", true);
  await toggle(page, "Viajes", true);
  await toggle(page, "Pozo", false);
  await toggle(page, "Tareas", false);
  await press(page, "Empezar con 2 módulos");

  // An empty account: what is not there yet is not mentioned.
  await expectOnScreen(page, "Crea tu rutina");
  await expect(page).toHaveURL(/\/personal\/gym$/);
  await press(page, "Siguiente");
  await expectOnScreen(page, "Progreso, historial y más");
  await press(page, "Siguiente módulo");
  await expectOnScreen(page, "Agrega un lugar");
  await press(page, "Atrás");
  await expectOnScreen(page, "Progreso, historial y más");

  // Left with the keyboard, offered again on the first page, and finished.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/personal");
  await expect(page).toHaveURL(/\/personal\/gym$/);
  await expect(page.getByRole("region", { name: "Sigue tu recorrido" })).toBeVisible();
  await press(page, "Seguir");
  await expectOnScreen(page, "Crea tu rutina");
  await press(page, "Saltar Gym");
  await expectOnScreen(page, "Agrega un lugar");
  await press(page, "Siguiente");
  await expectOnScreen(page, "Tu mapa");
  await press(page, "Terminar");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/personal");
  await expect(page.getByRole("heading", { name: "Gym", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Sigue tu recorrido" })).toHaveCount(0);
  expect(broken).toEqual([]);
});

test("the welcome can be skipped, and any module toured from the settings", async ({ page }) => {
  await joinHousehold(page, newcomer("skip"));
  await press(page, "Saltar");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await page.goto("/ajustes/visualizacion");
  await press(page, "Pozo");
  await expectOnScreen(page, "Aportes y gastos");
  await expect(page.getByRole("complementary", { name: "Instalar la aplicación" })).toBeHidden();
  await press(page, "Terminar");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
