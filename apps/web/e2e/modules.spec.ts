import { expect, test } from "@playwright/test";

import { expectSound, join, openModule } from "./helpers";

test("a module goes off, says so at its address and comes back", async ({ page }, info) => {
  test.setTimeout(120_000);
  await join(page, `modules-${info.project.name}-${Date.now()}@example.com`);
  // Entering the space may still be under way, which cuts this short.
  await expect(async () => {
    await page.goto("/ajustes/modulos", { waitUntil: "networkidle" });
  }).toPass();
  await expectSound(page);

  for (const name of ["Gym", "Listas", "Notas", "Tareas"]) {
    const toggle = page.getByRole("switch", { name });
    const saved = page.waitForResponse((r) => r.request().method() === "PUT");
    await toggle.click();
    expect((await saved).status()).toBe(204);
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  }
  await expect(
    page.getByRole("link", { name: "Tareas", exact: true }).filter({ visible: true }),
  ).toHaveCount(0);

  // The page is still taking the change in, which can cut this short.
  await expect(async () => {
    await page.goto("/tareas");
  }).toPass();
  await expect(page.getByRole("button", { name: "Activar para todos" })).toBeVisible();

  await expect(async () => {
    await page.goto("/personal/gym", { waitUntil: "networkidle" });
  }).toPass();
  await expectSound(page);
  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  await expect(menu.getByRole("link", { name: "Viajes" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Espacio" })).toHaveCount(0);

  await page.getByRole("button", { name: "Activar" }).click();
  await expect(page.getByRole("button", { name: "Activar" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await openModule(page, "Espacio", "Viajes");
  await expect(page).toHaveURL(/personal\/viajes/);
});
