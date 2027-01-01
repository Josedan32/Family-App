import { expect, test } from "@playwright/test";

import { skipWelcome } from "./helpers";

const PASSWORD = "correct-horse-battery";
const stamp = Date.now();

test("register, create a household, invite, record, and verify visibility", async ({
  page,
  context,
}) => {
  // 1. Daniel registers and creates the household.
  // networkidle, not the default load event: on slower engines (WebKit) a
  // fill() issued before hydration attaches its onChange handler lands on
  // the DOM only, and React's next render (value={state}) wipes it out.
  await page.goto("/registro", { waitUntil: "networkidle" });
  await page.getByLabel("Correo").fill(`daniel${stamp}@example.com`);
  await page.getByLabel("Nombre").fill("Daniel");
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Registrarme" }).click();

  await page.getByLabel("Nombre del hogar").fill("Familia E2E");
  await page.getByRole("button", { name: "Crear" }).click();
  await skipWelcome(page);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  // The redirect above also fires a router.refresh(); clicking a nav link
  // while that is still in flight gets silently dropped.
  await page.waitForLoadState("networkidle");

  // From here on, navigate through the app's own nav links rather than
  // page.goto(): a hard navigation issued during a pending client-side
  // refresh gets cancelled ("interrupted by another navigation to /").

  // 2. Daniel issues an invite.
  await page.getByRole("link", { name: "Hogar", exact: true }).click();
  await page.getByRole("button", { name: "Crear invitación" }).click();
  const code = (await page.getByTestId("invite-code").textContent())?.trim() ?? "";
  expect(code).toHaveLength(8);

  // An open period: without one, a member's page does not load.
  const period = await page.request.post("/api/proxy/contribution-periods", {
    data: { period_month: `${new Date().toISOString().slice(0, 7)}-01`, goal_amount_minor: 900_000 },
  });
  expect(period.ok()).toBe(true);

  // 3. Daniel records income in his own space.
  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  await page
    .getByRole("button", { name: phone ? "Registrar movimiento" : "Nuevo movimiento" })
    .click();
  const form = page.getByRole("form", { name: "Registrar movimiento" });
  await form.getByRole("radio", { name: "Ingreso" }).click();
  await form.getByLabel("Monto").fill("2000000");
  await form.getByRole("radio", { name: "Salario" }).click();
  await form.getByRole("button", { name: "Agregar" }).click();
  const movements = page.getByRole("region", {
    name: phone ? "Últimos movimientos" : "Movimientos",
  });
  await expect(movements.getByRole("button", { name: /\+\$\s2\.000\.000/ })).toBeEnabled();

  // 4. Daniel sets everything private.
  // The panel closes by going back: navigating before it has would be undone.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The avatar at the top on a phone, the foot of the sidebar on desktop.
  await page.locator('a[href="/ajustes/perfil"]:visible').click();
  await page.getByRole("tab", { name: "Privacidad" }).click();
  for (const label of ["Ingresos", "Gastos", "Ahorros", "Deudas"]) {
    await page.getByRole("combobox", { name: label, exact: true }).selectOption("private");
  }
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Configuración guardada")).toBeVisible();

  // 5. Papá opens the shared link with no account, in a separate browser
  // context: signing up puts him in the household, and he sees nothing of
  // Daniel's.
  const papaPage = await context.browser()!.newContext().then((c) => c.newPage());
  await papaPage.goto(`/onboarding/hogar?code=${code}`, { waitUntil: "networkidle" });
  await papaPage.getByRole("button", { name: "Unirme" }).click();
  await expect(papaPage.getByLabel("Código de invitación")).toHaveValue(code);
  await papaPage.getByLabel("Correo").fill(`papa${stamp}@example.com`);
  await papaPage.getByLabel("Nombre").fill("Papá");
  await papaPage.getByLabel("Contraseña").fill(PASSWORD);
  await papaPage.getByRole("button", { name: "Registrarme" }).click();
  await skipWelcome(papaPage);
  await expect(papaPage.getByRole("heading", { name: "Inicio" })).toBeVisible();
  // The family space has shared money only.
  const daniel = papaPage.getByRole("link", { name: /Daniel/ });
  await expect(daniel).toBeVisible();
  await expect(papaPage.locator("body")).not.toContainText("2.000.000");
  // And his own page keeps what he decided to keep.
  await daniel.click();
  await expect(papaPage).toHaveURL(/\/hogar\/miembros\//);
  await expect(papaPage.getByText("Privado").first()).toBeVisible();
  await expect(papaPage.locator("body")).not.toContainText("2.000.000");
});
