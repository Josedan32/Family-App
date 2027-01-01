import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { skipWelcome } from "./helpers";

const PASSWORD = "correct-horse-battery";
const LONG_NAME = "Suscripciones y membresías digitales de toda la familia 2026";

/** The household's date, `offset` days from now, as the API writes it. */
function day(offset: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(
    Date.now() + offset * 86_400_000,
  );
}

async function register(page: Page, email: string) {
  await page.goto("/registro", { waitUntil: "networkidle" });
  // What is typed before the page is interactive gets cleared.
  await expect(async () => {
    await page.getByLabel("Correo").fill(email);
    await page.getByLabel("Nombre").fill("Daniel");
    await page.getByLabel("Contraseña").fill(PASSWORD);
    await expect(page.getByLabel("Correo")).toHaveValue(email, { timeout: 500 });
  }).toPass();
  await page.getByRole("button", { name: "Registrarme" }).click();
  await page.getByLabel("Nombre del hogar").fill("Familia Hub");
  await page.getByRole("button", { name: "Crear" }).click();
  await skipWelcome(page);
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function save(page: Page, method: "post" | "put", path: string, data: object) {
  const saved = await page.request[method](`/api/proxy${path}`, { data });
  expect(saved.ok(), `${path}: ${await saved.text()}`).toBe(true);
  return saved.json();
}

const AGE_CARD = `
import asyncio, sys
from datetime import timedelta
from urllib.parse import urlsplit
from uuid import UUID
from sqlalchemy import update
from family_api.config import get_settings
from family_api.db.models.credit_card import CreditCard
from family_api.db.session import get_session_factory

async def main():
    assert urlsplit(get_settings().database_url).hostname in ("localhost", "127.0.0.1")
    async with get_session_factory()() as session:
        await session.execute(update(CreditCard).where(CreditCard.id == UUID(sys.argv[1]))
            .values(created_at=CreditCard.created_at - timedelta(days=30)))
        await session.commit()

asyncio.run(main())
`;

/** A card recorded today has no statement yet, so this one is a month old. Local databases only. */
function ageCard(id: string) {
  const api = path.resolve(process.cwd(), "../api");
  const python = [".venv/Scripts/python.exe", ".venv/bin/python"]
    .map((p) => path.join(api, p))
    .find(existsSync);
  if (!python) throw new Error("No virtualenv in apps/api");
  execFileSync(python, ["-c", AGE_CARD, id], { cwd: api });
}

/** A debt with one installment due in `offset` days. */
const debt = (page: Page, name: string, offset: number) =>
  save(page, "post", "/me/debts", {
    name, creditor_type: "other", creditor_label: "Almacén", principal_minor: 900_000,
    installments_total: 9, installment_amount_minor: 100_000, first_installment_on: day(offset),
  });

async function expectAccessible(page: Page, where: string) {
  await page.mouse.move(0, 0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    // Colours cross-fade; measure them once they have settled, however long
    // the frame takes. The loading pulse never ends, so it does not count.
    await page.waitForTimeout(100);
    await page.waitForFunction(() =>
      document.getAnimations().every(
        (a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity,
      ),
    );
    const { violations } = await new AxeBuilder({ page }).analyze();
    const found = violations.map((v) => [v.id, v.nodes.map((n) => n.html)]);
    expect(found, `${where}, ${theme}`).toEqual([]);
    await test.info().attach(`${where} ${theme}`, {
      body: await page.screenshot(), contentType: "image/png",
    });
  }
}

async function expectNoOverflow(page: Page, where: string) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return { scrollWidth, clientWidth };
  });
  expect(scrollWidth, `horizontal scroll at ${where}`).toBeLessThanOrEqual(clientWidth);
}

async function expectTouchable(target: Locator) {
  const box = await target.boundingBox();
  // WebKit reports 44px as 43.99997 once the sheet has moved.
  expect(Math.round(box?.width ?? 0)).toBeGreaterThanOrEqual(44);
  expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
}

test.use({ actionTimeout: 10_000 });

test("the bell counts what is due and follows every payment and limit", async ({ page }, info) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    // A reload cuts the prefetches of a production build, and WebKit reports each.
    const cut = message.text().startsWith("Failed to fetch RSC payload");
    if (message.type() === "error" && !cut) errors.push(message.text());
  });
  await register(page, `avisos-${info.project.name}-${Date.now()}@example.com`);
  const bell = page.getByRole("button", { name: /^Avisos/ });
  const sheet = page.getByRole("dialog", { name: "Avisos" });

  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  await expect(bell).toHaveAccessibleName("Avisos");
  await bell.click();
  await expect(sheet.getByText("Estás al día")).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/personal\/finanzas$/);

  await debt(page, "Moto", -3);
  await debt(page, "Nevera", 3);
  const card = await save(page, "post", "/me/credit-cards", {
    nickname: "Visa", bank_label: "Banco", credit_limit_minor: 5_000_000,
    interest_rate_monthly_pct: 2, minimum_payment_pct: 5,
    statement_cutoff_day: Number(day(-10).slice(8)), payment_due_days: 14,
  });
  ageCard(card.id);
  await save(page, "post", `/me/credit-cards/${card.id}/purchases`, {
    description: "Mercado", amount_minor: 600_000, purchased_on: day(-15),
  });
  const category = await save(page, "post", "/categories", { name: LONG_NAME, kind: "expense" });
  await save(page, "post", "/me/transactions", {
    kind: "expense", category_ids: [category.id], amount_minor: 90_000,
    occurred_on: day(0), name: "Streaming", payment_method: "cash",
  });

  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  await expect(bell).toHaveAccessibleName("Avisos: 3 pendientes");

  // A limit already passed: the bell follows without a reload.
  await page.goto("/personal/presupuestos?vista=categorias", { waitUntil: "networkidle" });
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  const budgets = page.getByRole("region", { name: "Presupuestos" });
  const limit = budgets.getByLabel(`Límite mensual de ${LONG_NAME}`);
  await budgets.getByRole("button", { name: new RegExp(`Poner límite a ${LONG_NAME}`) }).click();
  await limit.fill("50000");
  await limit.press("Enter");
  await expect(bell).toHaveAccessibleName("Avisos: 4 pendientes");

  await bell.click();
  const row = (name: string) => sheet.getByRole("listitem").filter({ hasText: name });
  await expect(row("Moto")).toContainText("En mora");
  await expect(row("Nevera")).toContainText("Vence en 3 días");
  await expect(row("Visa")).toContainText("Vence en 4 días");
  await expect(row(LONG_NAME)).toContainText("Presupuesto superado");
  await expect(row("Moto").getByRole("button")).toHaveCount(0);
  for (const target of await sheet.getByRole("link").or(sheet.getByRole("button")).all()) {
    await expectTouchable(target);
  }

  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoOverflow(page, "360, sheet open");
  for (const [width, height] of [[430, 932], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expectAccessible(page, `sheet ${width}x${height}`);
  }
  await page.setViewportSize(original);

  // Paying the late installment, from the notice itself.
  await row("Moto").getByRole("link").click();
  await expect(page).toHaveURL(/\/finanzas\/deudas\/[\w-]+$/);
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Registrar abono" }).click();
  const payment = page.getByRole("dialog", { name: "Registrar abono" });
  await payment.getByLabel("Monto").fill("100000");
  await payment.getByRole("button", { name: "Registrar abono" }).click();
  await expect(bell).toHaveAccessibleName("Avisos: 3 pendientes");

  await bell.click();
  await row("Visa").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/finanzas/tarjetas/${card.id}$`));
  await expect(sheet).toHaveCount(0);

  await bell.click();
  await row(LONG_NAME).getByRole("link").click();
  await expect(page).toHaveURL(/\/personal\/presupuestos\?vista=categorias$/);
  await expect(sheet).toHaveCount(0);
  await expect(budgets).toBeInViewport();

  await bell.click();
  // It leaves the list at once; the reload below must not overtake the request.
  const dismissed = page.waitForResponse((response) => response.url().endsWith("/dismiss"));
  await sheet.getByRole("button", { name: "Descartar el aviso de Nevera" }).click();
  await expect(row("Nevera")).toHaveCount(0);
  await expect(row("Visa")).toBeVisible();
  expect((await dismissed).status()).toBe(204);
  // Every step so far happened in the same document.
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);

  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  await expect(bell).toHaveAccessibleName("Avisos: 2 pendientes");
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoOverflow(page, "360, header");
  const header = page.locator("header").filter({ has: bell });
  expect(await header.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  for (const target of await header.getByRole("link").or(header.getByRole("button")).all()) {
    if (!(await target.isVisible())) continue;
    await expectTouchable(target);
    const box = (await target.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  expect(errors).toEqual([]);
  await info.attach("header 360", { body: await page.screenshot(), contentType: "image/png" });
});

test("emails are off until the member turns them on", async ({ page }, info) => {
  test.setTimeout(90_000);
  const email = `correo-avisos-${info.project.name}-${Date.now()}@example.com`;
  await register(page, email);

  await page.goto("/ajustes", { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Preferencias" }).click();
  await expect(page).toHaveURL(/\/ajustes\/visualizacion$/);
  const emails = page.getByRole("switch", { name: "Recibir avisos por correo" });
  await expect(emails).not.toBeChecked();
  await expect(page.getByText(email)).toBeVisible();
  await expectTouchable(emails);

  await emails.click();
  await expect(emails).toBeChecked();
  await expect(emails).toBeEnabled();
  await page.reload({ waitUntil: "networkidle" });
  await expect(emails).toBeChecked();

  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoOverflow(page, "360, settings");
  const tabs = page.getByRole("tablist").getByRole("tab");
  await expect(tabs).toHaveText(["Perfil", "Módulos", "Privacidad", "Preferencias"]);
  for (const tab of await tabs.all()) {
    const label = await tab.textContent();
    await expectTouchable(tab);
    const fit = await tab.evaluate((e) => {
      const text = document.createRange();
      text.selectNodeContents(e);
      const inside = text.getBoundingClientRect();
      const box = e.getBoundingClientRect();
      const list = e.parentElement!.getBoundingClientRect();
      return {
        whole: inside.left >= box.left && inside.right <= box.right && e.scrollWidth <= e.clientWidth,
        lines: text.getClientRects().length,
        shown: box.left >= list.left && box.right <= list.right && box.right <= innerWidth,
      };
    });
    expect(fit, `${label} at 360px`).toEqual({ whole: true, lines: 1, shown: true });
  }
  await info.attach("tabs 360", { body: await page.screenshot(), contentType: "image/png" });

  for (const [width, height] of [[430, 932], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expectAccessible(page, `settings ${width}x${height}`);
  }
});
