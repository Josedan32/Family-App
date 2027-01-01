import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { expectSound, join, skipWelcome } from "./helpers";

const PASSWORD = "correct-horse-battery";
/** Where to leave a picture of each screen, when someone wants to look at them. */
const SHOTS = process.env.E2E_SHOTS;

/** The whole look at one screen: overflow, axe, target size, and its pictures. */
async function inspect(page: Page, name: string, project: string) {
  await expectSound(page);
  const size = page.viewportSize()!;
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [content, room] = await page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.clientWidth,
    ]);
    expect(content, `horizontal overflow at ${width}px in ${name}`).toBeLessThanOrEqual(room);
    const small = await page.evaluate(() => {
      const root = document.querySelector("[role=dialog]") ?? document.querySelector("main")!;
      return [...root.querySelectorAll("button, input, select")]
        .filter((element) => {
          const { width, height } = element.getBoundingClientRect();
          return width > 1 && (height < 43.9 || width < 43.9);
        })
        .map((element) => element.outerHTML.slice(0, 160));
    });
    expect(small, `targets under 44px at ${width}px in ${name}`).toEqual([]);
    for (const theme of SHOTS ? ["light", "dark"] : []) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/${project}-${name}-${width}-${theme}.png` });
    }
  }
  await page.setViewportSize(size);
}

/** Reached with Tab alone, and visibly so. */
async function tabTo(page: Page, target: Locator) {
  for (let step = 0; step < 60; step++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      const ring = await target.evaluate((element) => {
        const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(element);
        return (outlineStyle !== "none" && parseFloat(outlineWidth) > 0) || boxShadow !== "none";
      });
      expect(ring, "the focus shows").toBe(true);
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error("Tab never reached the target");
}

async function press(page: Page, target: Locator) {
  await tabTo(page, target);
  await page.keyboard.press("Enter");
}

async function joinAs(admin: Page, browser: Browser, role: string, name: string, email: string) {
  const invite = await admin.request.post("/api/proxy/households/current/invites", {
    data: { role_granted: role },
  });
  const { code } = await invite.json();
  const context = await browser.newContext({
    ignoreHTTPSErrors: true, serviceWorkers: "block",
    baseURL: new URL(admin.url()).origin, viewport: admin.viewportSize(),
  });
  const page = await context.newPage();
  await page.goto(`/onboarding/hogar?code=${code}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Unirme" }).click();
  await expect(page.getByLabel("Código de invitación")).toHaveValue(code);
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Registrarme" }).click();
  await skipWelcome(page);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  return page;
}

const visit = (page: Page, path: string) => page.goto(path, { waitUntil: "networkidle" });

test("an administrator runs the household, and nobody else does", async ({
  page, browser, browserName,
}, info) => {
  test.setTimeout(240_000);
  const stamp = `${Date.now()}${info.project.name}`;
  // WebKit on a desktop tabs through fields only, as Safari does by default.
  const reach = browserName === "webkit"
    ? (_: Page, target: Locator) => target.click()
    : press;

  await join(page, `ana${stamp}@example.com`);
  const papa = await joinAs(page, browser, "adult", "Papá", `papa${stamp}@example.com`);
  const guest = await joinAs(page, browser, "guest", "Visita", `visita${stamp}@example.com`);
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const period = await page.request.post("/api/proxy/contribution-periods", {
    data: { period_month: month, goal_amount_minor: 900_000 },
  });
  expect(period.ok()).toBe(true);
  const { id: periodId } = await period.json();
  const paid = await papa.request.post(
    `/api/proxy/contribution-periods/${periodId}/contributions`,
    { data: { amount_minor: 300_000, paid_on: new Date().toISOString().slice(0, 10) } },
  );
  expect(paid.ok()).toBe(true);

  // The name of the household.
  await visit(page, "/hogar");
  await inspect(page, "hogar", info.project.name);
  await reach(page, page.getByRole("button", { name: "Cambiar nombre" }));
  await expect(page.getByRole("dialog")).toBeVisible();
  await inspect(page, "hogar-nombre", info.project.name);
  await page.getByLabel("Nombre del hogar").fill("   ");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Escribe un nombre")).toBeVisible();
  await page.getByLabel("Nombre del hogar").fill("Casa Hernández");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Casa Hernández", level: 1 })).toBeVisible();

  // The goal of the open period, with its totals.
  await visit(page, "/aportes/periodos");
  await inspect(page, "periodos", info.project.name);
  await reach(page, page.getByRole("button", { name: /^Corregir meta de/ }));
  await inspect(page, "periodos-meta", info.project.name);
  await page.getByLabel("Meta del hogar").fill("1200000");
  await page.getByRole("button", { name: "Guardar meta" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("main").getByText(/1\.200\.000/)).toBeVisible();
  await visit(page, `/aportes/${periodId}`);
  await inspect(page, "periodo", info.project.name);
  await page.getByRole("button", { name: /^Corregir meta de/ }).click();
  await page.getByLabel("Meta del hogar").fill("600000");
  await page.getByRole("button", { name: "Guardar meta" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("main").getByText(/600\.000/).first()).toBeVisible();
  await expect(page.getByRole("main").getByText(/50\s?%/).first()).toBeVisible();

  // Categories.
  await visit(page, "/ajustes/perfil");
  await inspect(page, "ajustes", info.project.name);
  await reach(page, page.getByRole("button", { name: /^Categorías/ }));
  const manager = page.getByRole("dialog");
  const newCategory = manager.getByRole("button", { name: "Nueva categoría" });
  const categoryName = manager.getByLabel("Nombre");
  await reach(page, newCategory);
  await categoryName.fill("Mascotas");
  await page.keyboard.press("Enter");
  const editPets = manager.getByRole("button", { name: "Editar Mascotas" });
  await expect(editPets).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/ajustes/perfil");
  await inspect(page, "categorias", info.project.name);
  await reach(page, newCategory);
  await categoryName.fill("comida");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Ya existe una categoría con ese nombre")).toBeVisible();
  await manager.getByRole("button", { name: "Volver" }).click();
  await reach(page, editPets);
  await categoryName.fill("Perro");
  await page.keyboard.press("Enter");
  const editDog = manager.getByRole("button", { name: "Editar Perro" });
  await expect(editDog).toBeFocused();
  await editDog.click();
  await reach(page, manager.getByRole("button", { name: "Archivar" }));
  await expect(manager.getByRole("button", { name: "No", exact: true })).toBeFocused();
  await inspect(page, "categorias-archivar", info.project.name);
  await manager.getByRole("button", { name: "Sí, archivar" }).click();
  await expect(editDog).toBeHidden();
  await expect(newCategory).toBeVisible();

  // Nobody else sees any of it, and the API agrees.
  for (const other of [papa, guest]) {
    await visit(other, "/hogar");
    await expect(other.getByRole("heading", { name: "Casa Hernández" })).toBeVisible();
    await expect(other.getByRole("button", { name: /Cambiar nombre|^Editar/ })).toHaveCount(0);
    await visit(other, "/aportes/periodos");
    await expect(other.getByRole("button", { name: /Corregir meta/ })).toHaveCount(0);
    await visit(other, "/ajustes/perfil");
    await other.getByRole("button", { name: /^Categorías/ }).click();
    const sheet = other.getByRole("dialog");
    await expect(sheet.getByText("Comida", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Nueva categoría" })).toHaveCount(other === papa ? 1 : 0);
    await expect(sheet.getByRole("button", { name: /^Editar/ })).toHaveCount(0);
    for (const [path, data] of [
      ["households/current", { name: "Otro" }],
      [`contribution-periods/${periodId}`, { goal_amount_minor: 1 }],
    ] as const) {
      expect((await other.request.patch(`/api/proxy/${path}`, { data })).status()).toBe(403);
    }
  }

  const members = (await (await page.request.get("/api/proxy/households/current")).json())
    .members as { id: string; display_name: string }[];
  const loan = (name: string) => ({
    data: {
      lender_member_id: members.find((m) => m.display_name === "Prueba")!.id,
      borrower_member_id: members.find((m) => m.display_name === name)!.id,
      amount_minor: 100_000, lent_on: new Date().toISOString().slice(0, 10),
    },
  });
  expect((await page.request.post("/api/proxy/loans", loan("Papá"))).status()).toBe(201);

  // Taking someone out, while their page is still open.
  await visit(page, "/hogar");
  await reach(page, page.getByRole("button", { name: "Editar a Papá" }));
  await reach(page, page.getByRole("button", { name: "Retirar del hogar" }));
  await expect(
    page.getByText(
      "¿Retirar a Papá? Sus registros se conservan, pero solo podrá volver a este hogar con una invitación nueva.",
    ),
  ).toBeVisible();
  await inspect(page, "hogar-retirar", info.project.name);
  await page.getByRole("button", { name: "Sí, retirar" }).click();
  await expect(page.getByText("Retirado")).toBeVisible();
  await expect(page.getByRole("link", { name: /Papá/ })).toBeFocused();
  await inspect(page, "hogar-retirado", info.project.name);
  expect((await papa.request.get("/api/proxy/households/current")).status()).toBe(404);
  expect((await papa.request.get("/api/proxy/contribution-periods")).status()).toBe(404);

  // What they paid stays, with their name.
  await visit(page, `/aportes/${periodId}`);
  await expect(page.getByRole("main").getByText("Papá").first()).toBeVisible();
  await expect(page.getByRole("main").getByText(/50\s?%/).first()).toBeVisible();

  // The loan stays; another one cannot name them.
  await visit(page, "/finanzas/prestamos");
  await expect(page.getByRole("main").getByText(/Papá/).first()).toBeVisible();
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  const borrowers = page.getByLabel("Quién recibe");
  await expect(borrowers.getByRole("option", { name: "Prueba" })).toBeAttached();
  await expect(borrowers.getByRole("option", { name: "Papá" })).toHaveCount(0);
  await inspect(page, "prestamo-nuevo", info.project.name);
  expect((await page.request.post("/api/proxy/loans", loan("Papá"))).status()).toBe(409);
});

test("someone with their own household moves to another with a code", async ({
  page, browser,
}, info) => {
  test.setTimeout(240_000);
  const stamp = `${Date.now()}${info.project.name}`;
  await join(page, `move-admin${stamp}@example.com`);
  const invite = await page.request.post("/api/proxy/households/current/invites", {
    data: { role_granted: "adult" },
  });
  const { code } = await invite.json();

  const context = await browser.newContext({
    ignoreHTTPSErrors: true, serviceWorkers: "block",
    baseURL: new URL(page.url()).origin, viewport: page.viewportSize(),
  });
  const ana = await context.newPage();
  await join(ana, `move-ana${stamp}@example.com`);
  await ana.request.patch("/api/proxy/households/current", { data: { name: "Casa de Ana" } });
  const mine = await ana.request.get("/api/proxy/categories?kind=expense");
  const [category] = await mine.json();
  const spent = await ana.request.post("/api/proxy/me/transactions", {
    data: {
      kind: "expense", category_ids: [category.id], amount_minor: 45_000,
      // The household's day, not the one in UTC.
      occurred_on: new Date().toLocaleDateString("sv-SE", { timeZone: "America/Bogota" }),
      name: "Almuerzo",
    },
  });
  expect(spent.ok()).toBe(true);

  await visit(ana, "/hogar");
  await ana.getByRole("link", { name: "Cambiarme a otro hogar con un código" }).click();
  await expect(ana.getByRole("heading", { name: "Cambiarme de hogar" })).toBeVisible();
  await ana.waitForLoadState("networkidle");
  await expectSound(ana);
  await ana.getByLabel("Código del hogar").fill(code);
  await ana.getByRole("button", { name: "Continuar" }).click();

  await expect(ana.getByRole("heading", { name: "Cambiarte a Hogar de prueba" })).toBeVisible();
  await expect(ana.getByText("1 movimiento", { exact: true })).toBeVisible();
  await expect(ana.getByText(/Nadie más queda en Casa de Ana/)).toBeVisible();
  await expectSound(ana);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/${info.project.name}-move.png`, fullPage: true });
  await ana.getByRole("button", { name: "Cambiarme a Hogar de prueba" }).click();

  await expect(ana.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await expect(ana.getByText("Casa de Ana")).toHaveCount(0);
  await visit(ana, "/hogar");
  await expect(ana.getByRole("heading", { name: "Hogar de prueba" })).toBeVisible();
  const kept = await ana.request.get("/api/proxy/me/transactions");
  expect((await kept.json()).items).toMatchObject([{ name: "Almuerzo", amount_minor: 45_000 }]);
  await context.close();
});
