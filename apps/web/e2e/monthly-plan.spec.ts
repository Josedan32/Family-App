import { expect, test } from "@playwright/test";

import { expectSound, join, onPhone } from "./helpers";

const SHOTS = process.env.E2E_SHOTS;

test("a month is planned once, paid line by line and repeats", async ({ page }) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const shot = async (name: string) => {
    if (!SHOTS) return;
    for (const [width, theme] of [[390, "light"], [390, "dark"], [820, "light"], [1440, "light"], [1440, "dark"]] as const) {
      const size = page.viewportSize()!;
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((t) => void (document.documentElement.dataset.theme = t), theme);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png` });
      await page.setViewportSize(size);
    }
    await page.evaluate(() => void (document.documentElement.dataset.theme = "light"));
  };
  const region = (name: string) => page.getByRole("region", { name, exact: true });
  const sheet = page.getByRole("dialog");

  await join(page, `plan-${Date.now()}@example.com`);
  await page.goto("/personal/presupuestos", { waitUntil: "networkidle" });
  await expect(page.getByText("Todavía no tienes un plan")).toBeVisible();
  await shot("empty");

  await page.getByRole("button", { name: "Armar mi plan" }).click();
  await page.getByLabel("Monto").fill("2000000");
  await shot("step1");
  await page.getByRole("button", { name: "Seguir" }).click();
  await page.getByLabel("Monto de Arriendo").fill("700000");
  await page.getByLabel("Monto de Internet").fill("80000");
  await shot("step2");
  await expectSound(page, [340, 390]);
  await page.getByRole("button", { name: "Seguir" }).click();
  await page.getByLabel("Monto de Mercado y comida").fill("400000");
  await page.getByLabel("Monto de Lo que no anoto").fill("100000");
  await expect(page.getByText(/\$\s720\.000/)).toBeVisible();
  await shot("step3");
  await page.getByRole("button", { name: "Empezar mi mes" }).click();

  const summary = region("Cómo va el mes");
  await expect(summary).toContainText(/\$\s720\.000/);

  await page.getByRole("button", { name: "Pagar: Arriendo" }).click();
  await shot("pay");
  await expectSound(page, [340]);
  await sheet.getByRole("button", { name: "Registrar pago" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pagar: Arriendo" })).toHaveCount(0);

  // A movement of its category lands in the line by itself.
  const record = onPhone(page) ? "Registrar movimiento" : "Nuevo movimiento";
  await page.getByRole("button", { name: record }).click();
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Monto").fill("150000");
  await sheet.getByRole("radio", { name: "Comida" }).click();
  await expect(sheet.getByRole("group", { name: "Presupuesto" })).toContainText("Mercado y comida");
  await shot("entry");
  await sheet.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(region("Vives y disfrutas")).toContainText(/\$\s150\.000/);
  await expect(summary).toContainText(/\$\s720\.000/);

  await page.getByRole("button", { name: "Agregar a Fijos" }).click();
  await sheet.getByLabel("Nombre").fill("Gimnasio y piscina");
  await sheet.getByLabel("Monto al mes").fill("60000");
  await sheet.getByLabel("Día").fill("3");
  await sheet.getByRole("button", { name: /^\+\d+ más$/ }).click();
  await sheet.getByRole("radio", { name: "Gym" }).click();
  await shot("add");
  await expectSound(page, [340]);
  await sheet.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(summary).toContainText(/\$\s660\.000/);
  await shot("month");
  await expectSound(page, [340, 390, 768, 820, 1024, 1280, 1440]);

  await page.getByRole("button", { name: "Ver Arriendo" }).click();
  await shot("line");
  await sheet.getByRole("button", { name: "Editar" }).click();
  await shot("edit");
  await expectSound(page, [340]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Organizar" }).click();
  await shot("organize");
  await sheet.getByRole("radio", { name: "Categorías" }).click();
  await shot("subcategories");
  await expectSound(page, [340]);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  await page.getByRole("button", { name: "Mes siguiente" }).click();
  await expect(page.getByText(/se armó solo/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pagar: Arriendo" })).toBeVisible();
  await shot("next");
  await page.getByRole("radio", { name: "Por categoría" }).click();
  await shot("limits");
  expect(failures).toEqual([]);
});
