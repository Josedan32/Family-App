import { expect, test } from "@playwright/test";

import { expectSound, join, register } from "./helpers";

test("deletes the account for good and frees its email", async ({ page }, info) => {
  const email = `delete-${info.project.name}-${Date.now()}@example.com`;
  await join(page, email);
  await page.goto("/ajustes/perfil", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Eliminar mi cuenta" }).click();

  await expect(page.getByText("El hogar Hogar de prueba, porque no hay nadie más")).toBeVisible();
  await expectSound(page);

  const confirm = page.getByRole("button", { name: "Eliminar mi cuenta" });
  await page.getByLabel("Escribe ELIMINAR para confirmar").fill("ELIMINAR");
  await page.getByLabel("Tu contraseña").fill("not-the-password");
  await confirm.click();
  await expect(page.getByText("La contraseña no es correcta")).toBeVisible();

  await page.getByLabel("Tu contraseña").fill("correct-horse-battery");
  await confirm.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText("Tu cuenta se eliminó")).toBeVisible();

  await page.goto("/ajustes/perfil");
  await expect(page).toHaveURL(/\/login$/);

  await register(page, email, "Otra vez");
  await expect(page.getByLabel("Nombre del hogar")).toBeVisible();
});
