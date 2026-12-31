import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { onPhone, openModule } from "./helpers";

// Without the service worker, whose requests `page.route` cannot hold back.
test.use({ serviceWorkers: "block" });

const PASSWORD = "correct-horse-battery";
const API = path.resolve(process.cwd(), "../api");
const LONG_NAME = "Suscripciones y membresías digitales de toda la familia 2026";

/** Closes the hub for one person: uses DATABASE_URL, or apps/api/.env. Local databases only. */
function closeHub(email: string) {
  const python = [".venv/Scripts/python.exe", ".venv/bin/python"]
    .map((p) => path.join(API, p))
    .find(existsSync);
  if (!python) throw new Error("No virtualenv in apps/api");
  execFileSync(python, ["scripts/personal_hub.py", "--email", email, "--disable"], { cwd: API });
}

async function register(page: Page, email: string, name: string) {
  await page.goto("/registro", { waitUntil: "networkidle" });
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Registrarme" }).click();
}

async function createHousehold(page: Page) {
  await page.getByLabel("Nombre del hogar").fill("Familia Hub");
  await page.getByRole("button", { name: "Crear" }).click();
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function overflows(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}

async function expectAccessible(page: Page) {
  // Whatever was clicked last fades while the pointer rests on it.
  await page.mouse.move(0, 0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    // Colours cross-fade; measure them once they have settled.
    await page.waitForTimeout(400);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => [v.id, v.nodes.map((n) => n.html)]), theme).toEqual([]);
  }
}

// Fail fast on a missing element instead of using up the whole test.
test.use({ actionTimeout: 10_000 });

test("a new member records an expense and sees a budget exceeded", async ({ page }, info) => {
  test.setTimeout(120_000);
  const email = `hub-${info.project.name}-${Date.now()}@example.com`;
  await register(page, email, "Daniel");
  await createHousehold(page);

  const created = await page.request.post("/api/proxy/categories", {
    data: { name: LONG_NAME, kind: "expense" },
  });
  expect(created.ok()).toBe(true);

  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Personal", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Finanzas", level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");

  // Record a nine-digit expense.
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  await page
    .getByRole("button", { name: phone ? "Registrar movimiento" : "Nuevo movimiento" })
    .click();
  const form = page.getByRole("form", { name: "Registrar movimiento" });
  await form.getByLabel("Monto").fill("987654321");
  await expect(form.getByRole("radio", { name: "Comida" })).toBeVisible();
  const more = form.getByRole("button", { name: /^\+\d+ más$/ });
  if (await more.count()) await more.click();
  await form.getByRole("radio", { name: LONG_NAME }).click();
  await form.getByRole("button", { name: "Agregar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");
  const movements = page.getByRole("region", {
    name: phone ? "Últimos movimientos" : "Movimientos",
  });
  await expect(movements.getByRole("button", { name: /987\.654\.321/ })).toBeEnabled();

  // Set a limit below it, on the budgets page.
  await page.goto("/personal/presupuestos", { waitUntil: "networkidle" });
  const budgets = page.getByRole("region", { name: "Presupuestos" });
  await budgets.getByRole("button", { name: new RegExp(`Poner límite a ${LONG_NAME}`) }).click();
  await budgets.getByLabel(`Límite mensual de ${LONG_NAME}`).fill("100000");
  await budgets.getByLabel(`Límite mensual de ${LONG_NAME}`).press("Enter");
  await expect(budgets.getByText(/Superado por \$\s987\.554\.321/)).toBeVisible();

  // The savings and comparison views, with a month selected.
  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  if (phone) await page.getByRole("tab", { name: "6 meses" }).click();
  await page.getByRole("radio", { name: "Comparar" }).click();
  await expect(page.getByTestId("trend-figure")).toContainText("987.654.321");

  for (const width of [360, 375, 640, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflows(page), `horizontal overflow at ${width}px`).toBe(false);
    const cut = await page
      .getByTestId("kpi-amount")
      .evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
    expect(cut, `amounts wider than their card at ${width}px`).toEqual([]);
  }

  await expectAccessible(page);
});

test("a member marks where they were and where they want to go", async ({ page }, info) => {
  test.setTimeout(120_000);
  await register(page, `viajes-${info.project.name}-${Date.now()}@example.com`, "Daniel");
  await createHousehold(page);
  const files: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/travel/")) files.push(pathname);
  });

  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  expect(files).toEqual([]);
  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  await openModule(page, "Espacio", "Viajes");
  await expect(page.getByText("Toca un país o agrega tu primer lugar")).toBeVisible();
  await expect(menu.locator("ul [aria-current]")).toHaveText(onPhone(page) ? "Espacio" : "Viajes");
  expect(files).toEqual(["/travel/map.v1.json"]);
  await expectAccessible(page);

  // From the panel, with the keyboard alone and without accents.
  const add = page.getByRole("button", { name: "Agregar lugar" });
  for (const [query, result, status] of [
    ["medellin", /^Medellín.*Antioquia/, "Vivo aquí"], ["peru", /^Perú/, "Estuve"],
    ["japon", /^Japón/, "Quiero ir"], ["ciudad del vaticano", /^Ciudad del Vaticano/, "Estuve"],
  ] as const) {
    await add.press("Enter");
    const panel = page.getByRole("dialog", { name: "Agregar lugar" });
    await panel.getByRole("searchbox").pressSequentially(query);
    await panel.getByRole("button", { name: result }).first().press("Enter");
    await panel.getByRole("radio", { name: "Estuve" }).focus();
    for (const step of ["Estuve", "Quiero ir", "Vivo aquí"].slice(1, ["Estuve", "Quiero ir", "Vivo aquí"].indexOf(status) + 1)) {
      await page.keyboard.press("ArrowRight");
      await expect(panel.getByRole("radio", { name: step })).toBeChecked();
    }
    await panel.getByRole("button", { name: "Guardar" }).press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await expect(page.locator('[data-code="VA"]')).toHaveAttribute("data-status", "visited");
  await expect(page.locator('[data-code="JP"]')).toHaveAttribute("data-status", "wish");

  // The list opens the same card as the map, and what it changes stays.
  const list = page.getByRole("region", { name: "Tus lugares" });
  await list.getByRole("radio", { name: "Quiero ir" }).click();
  await list.getByRole("button", { name: "Japón" }).press("Enter");
  await page.getByRole("button", { name: "Ya fui a Japón" }).press("Enter");
  await expect(page.locator('[data-code="JP"]')).toHaveAttribute("data-status", "visited");
  await expect(page.locator("dl")).toContainText("Países4");
  await expectAccessible(page);
  await page.waitForLoadState("networkidle");
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator('[data-code="JP"]')).toHaveAttribute("data-status", "visited");
  await expect(list.getByRole("button", { name: "Japón" })).toBeVisible();

  // A tap on the map, once closer. Singapore is only a few pixels.
  await page.getByRole("radio", { name: "Asia" }).click();
  await page.waitForTimeout(600);
  const map = page.getByRole("img", { name: /Mapa del mundo/ });
  await map.scrollIntoViewIfNeeded();
  const at = await page.locator('[data-code="SG"]').evaluate((dot) => {
    const { x, y, width, height } = dot.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  await page.mouse.click(at.x, at.y);
  const singapore = page.getByRole("region", { name: "Singapur" });
  await singapore.getByRole("button", { name: "Quiero ir" }).click();
  await singapore.getByRole("button", { name: "Quitar Singapur" }).click();
  await expect(page.locator('[data-code="SG"]')).toHaveAttribute("data-status", "none");
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator('[data-code="SG"]')).toHaveAttribute("data-status", "wish");

  for (const width of [360, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflows(page), `horizontal overflow at ${width}px`).toBe(false);
  }
});

test("a month of several pages can be searched, filtered and read as a table", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await register(page, `mes-${info.project.name}-${Date.now()}@example.com`, "Daniel");
  await createHousehold(page);
  const categories = await (await page.request.get("/api/proxy/categories?kind=expense")).json();
  const food = categories.find((c: { name: string }) => c.name === "Comida").id;
  const today = new Date();
  const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const record = async (name: string, payment_method: string) => {
    const saved = await page.request.post("/api/proxy/me/transactions", {
      data: {
        kind: "expense", category_ids: [food], amount_minor: 987_654_321,
        occurred_on: `${month}-01`, name, payment_method,
      },
    });
    expect(saved.status()).toBe(201);
  };
  await record("Café viejo", "nequi");
  for (let done = 0; done < 200; done += 20) {
    await Promise.all(Array.from({ length: 20 }, (_, i) => record(`Compra ${done + i}`, "cash")));
  }

  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  if (phone) await page.getByRole("button", { name: "Ver los 201 movimientos" }).click();
  // On a phone the whole month is a sheet, which reloading keeps open.
  const movements = phone
    ? page.getByRole("dialog", { name: "Movimientos" })
    : page.getByRole("region", { name: "Movimientos" });
  const search = movements.getByRole("searchbox", { name: "Buscar" });
  await search.fill("cafe viejo");
  await expect(movements.getByText("1 de 201 movimientos")).toBeVisible();
  await search.fill("");

  await movements.getByRole("button", { name: "Filtros" }).click();
  const sheet = page.getByRole("dialog", { name: "Filtros" });
  await sheet.getByRole("button", { name: "Comida" }).click();
  await sheet.getByRole("button", { name: "Nequi" }).click();
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Ver 1 resultado" }).click();
  await expect(movements.getByRole("button", { name: /^Café viejo/ })).toBeVisible();
  await expectAccessible(page);

  await page.evaluate(() => window.localStorage.setItem("fh-view-mode", "table"));
  await page.reload({ waitUntil: "networkidle" });
  // A phone's full list follows the view mode; the desktop column never changes.
  const table = movements.getByRole("table", { name: "Movimientos" });
  if (phone) await expect(table.getByRole("row")).toHaveCount(202);
  else await expect(table).toHaveCount(0);
  await search.fill("cafe viejo");
  await expectAccessible(page);

  await movements.getByRole("button", { name: /Café viejo/ }).click();
  const movement = page.getByRole("dialog", { name: "Movimiento" });
  await movement.getByRole("button", { name: "Eliminar" }).click();
  // However long the figures take, the sheet is done once it is deleted.
  await page.route("**/finance-overview?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await movement.getByRole("button", { name: "Sí, eliminar" }).click();
  await expect(movements.getByText("0 de 200 movimientos")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/personal/finanzas");

  if (!phone) await expect(movements).toBeFocused();
  if (phone) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.unroute("**/finance-overview?*");
    await page.getByRole("button", { name: "Mes anterior" }).click();
    const before = page.url();
    await page.getByRole("button", { name: "Mes siguiente" }).click();
    await page.getByRole("button", { name: "Ver los 200 movimientos" }).click();
    await expect(page).toHaveURL(/\?mes=\d{4}-\d{2}&ver=movimientos$/);
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/personal\/finanzas\?mes=\d{4}-\d{2}$/);
    expect(page.url()).not.toBe(before);
  }
});

test("a member's own finances never leave the personal space", async ({ page }, info) => {
  test.setTimeout(90_000);
  await register(page, `recorrido-${info.project.name}-${Date.now()}@example.com`, "Daniel");
  await createHousehold(page);
  const create = async (path: string, data: object) => {
    const saved = await page.request.post(`/api/proxy${path}`, { data });
    expect(saved.ok(), path).toBe(true);
  };
  await create("/me/savings-goals", { name: "Viaje", target_amount_minor: 500_000, priority: "alta" });
  await create("/me/credit-cards", {
    nickname: "Visa", bank_label: "Banco", credit_limit_minor: 5_000_000,
    interest_rate_monthly_pct: 2, minimum_payment_pct: 5, statement_cutoff_day: 15,
  });

  await create("/me/debts", {
    name: "Nevera", creditor_type: "other", creditor_label: "Almacén", principal_minor: 900_000,
    installments_total: 9, installment_amount_minor: 100_000, first_installment_on: "2026-01-10",
  });

  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  const phone = onPhone(page);
  const go = (label: string) => openModule(page, "Finanzas", label);
  const expectSection = async (section: string) => {
    // A phone keeps every section inside the circle, which is what it marks.
    const label = phone ? "Finanzas" : section;
    await expect(page.locator('[data-space="personal"]')).toHaveCount(1);
    await expect(menu.locator("ul [aria-current]")).toHaveText(label);
  };

  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
  await expectSection("Resumen");
  await go("Ahorros");
  await expect(page.getByRole("heading", { name: "Ahorros", level: 1 })).toBeVisible();
  await expectSection("Ahorros");
  await expectAccessible(page);

  if (phone) {
    await page.getByRole("link", { name: "Registrar movimiento" }).click();
    const entry = page.getByRole("dialog", { name: "Nuevo movimiento" });
    await expect(entry.getByLabel("Monto")).toBeVisible();
    await entry.getByRole("button", { name: "Cerrar" }).click();
    await expect(page).toHaveURL(/\/personal\/finanzas$/);
    await go("Ahorros");
  }

  await page.getByRole("link", { name: /^Viaje\b/ }).click();
  await expect(page).toHaveURL(/\/finanzas\/ahorros\/.+/);
  await expectSection("Ahorros");
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(page.getByRole("heading", { name: "Ahorros", level: 1 })).toBeVisible();

  await go("Deudas");
  await expect(page.getByRole("heading", { name: "Deudas", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Préstamos" })).toBeVisible();
  await expect(page.getByText("En mora").first()).toBeVisible();
  await expectSection("Deudas");
  await expectAccessible(page);

  await go("Tarjetas");
  await page.getByRole("link", { name: /Ver movimientos y extractos/ }).click();
  await expect(page.getByRole("heading", { name: "Visa", level: 1 })).toBeVisible();
  await expectSection("Tarjetas");

  // Collapsed on a short screen the menu scrolls, and each name stays by its icon.
  if (!phone) {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 1280, height: 500 });
    await menu.getByRole("button", { name: "Contraer menú" }).click();
    const loans = menu.getByRole("link", { name: "Préstamos" });
    await loans.hover();
    const name = loans.getByText("Préstamos");
    await expect(name).toHaveCSS("opacity", "1");
    const [row, label] = [(await loans.boundingBox())!, (await name.boundingBox())!];
    expect(label.x).toBeGreaterThan(row.x + row.width);
    expect(Math.abs(label.y + label.height / 2 - (row.y + row.height / 2))).toBeLessThan(2);
    // Signing out never leaves the window, however little of the menu fits.
    for (const height of [650, 500, 365]) {
      await page.setViewportSize({ width: 1280, height });
      const out = (await menu.getByRole("button", { name: "Cerrar sesión" }).boundingBox())!;
      expect(out.y + out.height, `at ${height}px`).toBeLessThanOrEqual(height);
    }
    await menu.getByRole("button", { name: "Expandir menú" }).click();
    await page.setViewportSize(size);
  }

  // The page scrolls here, so what sticks to its bottom has the menu below it.
  if (phone) {
    const button = await page.getByRole("button", { name: "Agregar compra" }).boundingBox();
    const bar = await menu.boundingBox();
    expect(button!.y + button!.height).toBeLessThanOrEqual(bar!.y);
  }
});

test("the family has four places, and the theme lives in settings", async ({ page }, info) => {
  test.setTimeout(90_000);
  await register(page, `menu-${info.project.name}-${Date.now()}@example.com`, "Daniel");
  await createHousehold(page);
  const household = await (await page.request.get("/api/proxy/households/current")).json();
  const categories = await (await page.request.get("/api/proxy/categories")).json();
  const expense = await page.request.post("/api/proxy/household-expenses", {
    data: {
      category_id: categories.find((c: { kind: string }) => c.kind === "expense").id,
      amount_minor: 45_000, occurred_on: "2026-12-01", name: "Mercado",
      funding: "member", paid_by_member_id: household.my_member_id, payment_method: "cash",
    },
  });
  expect(expense.ok()).toBe(true);
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  const menu = page.getByRole("navigation", {
    name: phone ? "Navegación principal" : "Navegación lateral",
  });

  for (const [url, label] of [
    ["/", "Inicio"], ["/aportes", "Pozo"], ["/aportes/periodos", "Pozo"], ["/hogar/gastos", "Pozo"],
    ["/tareas", "Tareas"], ["/ajustes/ausencias", "Tareas"], ["/hogar", "Hogar"],
  ]) {
    await page.goto(url, { waitUntil: "networkidle" });
    await expect(menu.locator('[aria-current="page"]'), url).toHaveText(label);
    await expect(page.getByRole("button", { name: /modo claro y oscuro/ })).toHaveCount(0);
  }

  await menu.getByRole("link", { name: "Pozo" }).click();
  await expectAccessible(page);
  await page.getByRole("tab", { name: "Gastos" }).click();
  await expect(page.getByRole("heading", { name: "Gastos del hogar", level: 1 })).toBeVisible();
  await expect(page.getByText("Mercado")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/ajustes/visualizacion", { waitUntil: "networkidle" });
  await expect(page.locator("[aria-current]")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("radio", { name: "Oscuro" }).click();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("radio", { name: "Oscuro" })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("every member has the hub until it is closed for them", async ({ page }, info) => {
  const email = `otro-${info.project.name}-${Date.now()}@example.com`;
  await register(page, email, "Otro");
  await createHousehold(page);

  const personal = page.getByRole("link", { name: "Personal", exact: true });
  await expect(personal.filter({ visible: true })).toHaveCount(1);
  const opened = await page.goto("/personal/finanzas");
  expect(opened?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Finanzas", level: 1 })).toBeVisible();

  closeHub(email);

  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await expect(personal).toHaveCount(0);
  const closed = await page.goto("/personal/finanzas");
  expect(closed?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Esta página no existe" })).toBeVisible();
  for (const url of ["/finanzas", "/finanzas?tab=debts", "/finanzas/tarjetas"]) {
    expect((await page.goto(url))?.status(), url).toBe(404);
  }
  const api = await page.request.get("/api/proxy/me/hub/finance-overview");
  expect(api.status()).toBe(404);
});
