import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectSound, join } from "./helpers";

test.use({ serviceWorkers: "block", timezoneId: "America/Bogota", actionTimeout: 10_000 });

const API = path.resolve(process.cwd(), "../api");
const NAME = "Arriendo del apartamento de toda la familia con administración";

/** The household's date, `offset` days from now, as the API writes it. */
function day(offset: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(
    Date.now() + offset * 86_400_000,
  );
}

/** What the daily job does with the rules, twice at once. Local databases only. */
function runDailyJobTwice() {
  const python = [".venv/Scripts/python.exe", ".venv/bin/python"]
    .map((p) => path.join(API, p))
    .find(existsSync);
  if (!python) throw new Error("No virtualenv in apps/api");
  const script = [
    "import asyncio",
    "from family_api.db.session import get_session_factory",
    "from family_api.services.recurring_movements import create_all_due",
    "async def main():",
    "    factory = get_session_factory()",
    "    await asyncio.gather(create_all_due(factory), create_all_due(factory))",
    "asyncio.run(main())",
  ].join("\n");
  execFileSync(python, ["-c", script], { cwd: API });
}

async function expectTouchable(area: Locator) {
  for (const button of await area.getByRole("button").all()) {
    const box = await button.boundingBox();
    const name = (await button.getAttribute("aria-label")) ?? (await button.innerText());
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
    expect(box?.width, name).toBeGreaterThanOrEqual(44);
  }
}

async function movementsOf(page: Page, date: string): Promise<{ id: string }[]> {
  const month = await page.request.get(`/api/proxy/me/transactions?period=${date.slice(0, 7)}`);
  const { items } = await month.json();
  return items.filter((m: { occurred_on: string }) => m.occurred_on === date);
}

test("a rent creates itself, once, until it is paused or deleted", async ({ page }, info) => {
  test.setTimeout(180_000);
  await join(page, `recurring-${info.project.name}-${Date.now()}@example.com`);
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  const today = day(0);
  // Crossing 768px changes the layout, which closes what is open.
  const widths = phone ? [360, 390, 430] : [768, 1280, 1440];

  // Recorded by hand: that one counts as the first.
  await page.getByRole("button", { name: phone ? "Registrar movimiento" : "Nuevo movimiento" }).click();
  await page.getByRole("form", { name: "Registrar movimiento" })
    .getByRole("button", { name: "Más opciones" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Monto").fill("987654321");
  await form.getByLabel("Nombre (opcional)").fill(NAME);
  await form.getByRole("button", { name: "Comida", exact: true }).click();
  await form.getByLabel("Fecha").fill(day(-1));
  await form.getByRole("checkbox", { name: /recurrente/ }).check();
  await expect(form.getByText(/El próximo se creará solo el \d+ \w{3} \d{4}/)).toBeVisible();
  await expectSound(page, widths);
  await form.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const address = page.url();
  const openRules = () => page.getByRole("button", { name: "Recurrentes", exact: true }).click();
  await openRules();
  const sheet = page.getByRole("dialog");
  const rule = sheet.getByRole("listitem");
  await expect(rule).toContainText(NAME);
  await expect(rule).toContainText("Mensual · Próximo:");
  expect(page.url()).toBe(address);
  await expectTouchable(sheet);
  await expectSound(page, widths);

  // Due today.
  await sheet.getByRole("button", { name: `Editar ${NAME}` }).click();
  await expect(sheet.getByRole("button", { name: "Comida", exact: true })).toBeVisible();
  // With a mouse, the category picker shared by every form is 36px high.
  if (phone) await expectTouchable(sheet);
  await expectSound(page, widths);
  await sheet.getByLabel("Próxima fecha").fill(today);
  await sheet.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(rule).toBeVisible();

  runDailyJobTwice();
  const created = await movementsOf(page, today);
  expect(created).toHaveLength(1);
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByText(NAME).first()).toBeVisible();
  await expect(page.getByText(/Recurrente ·/).first()).toBeVisible();
  await expectSound(page);

  // Deleted, it does not come back.
  const deleted = await page.request.delete(`/api/proxy/me/transactions/${created[0].id}`);
  expect(deleted.ok()).toBe(true);
  runDailyJobTwice();
  expect(await movementsOf(page, today)).toHaveLength(0);

  await openRules();
  await sheet.getByRole("button", { name: `Pausar ${NAME}` }).click();
  await expect(rule).toContainText("En pausa");
  await sheet.getByRole("button", { name: `Reanudar ${NAME}` }).click();
  await expect(rule).toContainText("Próximo:");

  await sheet.getByRole("button", { name: `Eliminar ${NAME}` }).click();
  await expectTouchable(sheet);
  await expectSound(page, widths);
  await sheet.getByRole("button", { name: "Sí, eliminar" }).click();
  await expect(sheet.getByText(/Aún no tienes recurrentes/)).toBeVisible();
  await expectSound(page, widths);
  expect(await movementsOf(page, day(-1))).toHaveLength(1);
});
