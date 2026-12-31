import { expect, test, type Page } from "@playwright/test";

import { expectSound, join } from "./helpers";

// In WebKit it answers before page.route can.
test.use({ serviceWorkers: "block" });

/** Where to leave a picture of each screen, when someone wants to look at them. */
const SHOTS = process.env.E2E_SHOTS;

async function shoot(page: Page, name: string, project: string) {
  if (!SHOTS) return;
  const size = page.viewportSize()!;
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/${project}-${name}-${width}-${theme}.png` });
    }
  }
  await page.setViewportSize(size);
}

async function post(page: Page, path: string, data: object) {
  const response = await page.request.post(`/api/proxy${path}`, { data });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return response.json();
}

function newCard(page: Page): Promise<{ id: string }> {
  return post(page, "/me/credit-cards", {
    nickname: "Visa", bank_label: "Banco", credit_limit_minor: 5_000_000,
    interest_rate_monthly_pct: 2, minimum_payment_pct: 5, statement_cutoff_day: 15,
  });
}

/** The points of the screen where a tap would land on it. */
function answeredBy(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((wanted) => {
    const points: string[] = [];
    for (let y = 4; y < innerHeight; y += 12) {
      for (let x = 4; x < innerWidth; x += 24) {
        if (document.elementFromPoint(x, y)?.closest(wanted)) points.push(`${x},${y}`);
      }
    }
    return points;
  }, selector);
}

test("the offer to install stays behind an open panel and comes back", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await join(page, `install-${info.project.name}-${Date.now()}@example.com`);
  await post(page, "/contribution-periods", {
    period_month: `${new Date().toISOString().slice(0, 7)}-01`, goal_amount_minor: 900_000,
  });
  await page.goto("/aportes", { waitUntil: "networkidle" });
  const offer = page.getByRole("complementary", { name: "Instalar la aplicación" });
  await expect(offer).toBeVisible();

  await page.getByRole("button", { name: "Registrar mi aporte" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  const accept = page.locator("aside button", { hasText: "Entendido" });
  await expect(accept).not.toBeVisible();
  // Nothing but the panel answers a tap, wherever on the screen it lands.
  expect(await answeredBy(page, "aside")).toEqual([]);
  await accept.evaluate((button: HTMLElement) => button.focus());
  await expect(accept).not.toBeFocused();
  await expectSound(page, [390, 1440]);
  await shoot(page, "sheet-over-offer", info.project.name);

  await sheet.getByRole("button", { name: "Cerrar" }).click();
  await expect(offer).toBeVisible();
  expect(await page.evaluate(() => document.cookie)).not.toContain("fh_install_seen");
  await expectSound(page, [390, 1440]);
  await shoot(page, "offer", info.project.name);
});

test("a closed statement's panel is over the offer to install too", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await join(page, `billed-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/", { waitUntil: "networkidle" });
  // Today the offer lives in the family space and this panel in the personal
  // one, so the two only meet here.
  const offer = await page.locator("aside", { hasText: "Añade Orbit" })
    .evaluate((aside) => aside.outerHTML);
  const card = await newCard(page);
  const today = new Date().toISOString().slice(0, 10);
  await post(page, `/me/credit-cards/${card.id}/purchases`, {
    description: "Mercado", amount_minor: 90_000, purchased_on: today,
  });
  let closed = false;
  await page.route(`**/me/credit-cards/${card.id}**`, async (route) => {
    if (route.request().method() === "DELETE") {
      closed = true;
      return route.fulfill({
        status: 409, contentType: "application/problem+json",
        json: { type: "purchase_already_billed", title: "Ya facturada", status: 409 },
      });
    }
    const response = await route.fetch();
    const body = await response.json();
    if (closed) {
      body.statements = [{
        id: "s1", cycle_starts_on: today, cycle_ends_on: today, payment_due_on: today,
        closing_balance_minor: 90_000, minimum_payment_minor: 9_000,
      }];
    }
    return route.fulfill({ response, json: body });
  });
  await page.goto(`/finanzas/tarjetas/${card.id}`, { waitUntil: "networkidle" });
  await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), offer);
  const aside = page.locator("aside", { hasText: "Añade Orbit" });
  await expect(aside).toBeVisible();
  await page.getByRole("tab", { name: "Compras" }).click();
  await page.getByRole("button", { name: "Borrar compra Mercado" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();

  const panel = page.getByRole("alertdialog");
  await expect(panel).toBeVisible();
  await expect(aside).not.toBeVisible();
  expect(await answeredBy(page, "aside")).toEqual([]);
  await expectSound(page, [390, 1440]);
  await shoot(page, "billed-over-offer", info.project.name);
  await panel.getByRole("button", { name: "Entendido" }).click();
  await expect(aside).toBeVisible();
});

test("a purchase keeps the name of its archived category", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await join(page, `archived-${info.project.name}-${Date.now()}@example.com`);
  const category = await post(page, "/categories", { kind: "expense", name: "Mudanza" });
  const card = await newCard(page);
  const today = new Date();
  const longAgo = new Date(today.getFullYear(), today.getMonth() - 2, 5).toISOString().slice(0, 10);
  for (const [description, purchased_on] of [
    ["Camión", today.toISOString().slice(0, 10)], ["Cajas", longAgo],
  ]) {
    await post(page, `/me/credit-cards/${card.id}/purchases`, {
      description, amount_minor: 120_000, purchased_on, category_id: category.id,
    });
  }
  const archived = await page.request.delete(`/api/proxy/categories/${category.id}`);
  expect(archived.ok()).toBe(true);

  await page.goto(`/finanzas/tarjetas/${card.id}`, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Compras" }).click();
  await expect(page.getByText(/· Mudanza/)).toHaveCount(2);
  await expectSound(page, [390, 1440]);
  await shoot(page, "archived-category", info.project.name);

  await page.getByRole("button", { name: "Agregar compra" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByText("Comida")).toBeAttached();
  await expect(form.getByText("Mudanza")).toHaveCount(0);
});

test("a reached goal says nothing of its priority", async ({ page }, info) => {
  await join(page, `goal-${info.project.name}-${Date.now()}@example.com`);
  for (const [name, saved] of [["Moto", 100_000], ["Viaje", 20_000]] as const) {
    const goal = await post(page, "/me/savings-goals", {
      name, target_amount_minor: 100_000, priority: "alta",
    });
    await post(page, `/me/savings-goals/${goal.id}/entries`, {
      kind: "deposit", amount_minor: saved, occurred_on: "2026-09-05",
    });
  }
  await page.goto("/finanzas/ahorros", { waitUntil: "networkidle" });
  await expect(page.getByText("Meta alcanzada")).toBeVisible();
  await expect(page.getByText("Prioridad Baja")).toHaveCount(0);
  await expect(page.getByText("Prioridad Alta")).toHaveCount(1);
  await expectSound(page, [390, 1440]);
  await shoot(page, "goals", info.project.name);
});

test("a photo is uploaded, and one from outside is never asked for", async ({ page }, info) => {
  await join(page, `photo-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/ajustes/perfil", { waitUntil: "networkidle" });
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 300;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "teal";
    context.fillRect(0, 0, 300, 300);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Editar foto").setInputFiles({
    name: "foto.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByText("Foto actualizada")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator('img[src^="data:image/jpeg;base64,"]:visible').first()).toBeVisible();
  await expectSound(page, [390, 1440]);
  await shoot(page, "photo", info.project.name);

  const outside = await page.request.patch("/api/proxy/me/profile", {
    data: { photo_url: "https://example.com/d.jpg" },
  });
  expect(outside.status()).toBe(400);
});
