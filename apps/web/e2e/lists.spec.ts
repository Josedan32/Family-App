import { expect, test, type Page } from "@playwright/test";

import { expectSound, join, onPhone, openModule } from "./helpers";

const SHOTS = process.env.E2E_SHOTS;
const WIDTHS = [360, 390, 768, 1440];

async function shot(page: Page, name: string) {
  if (!SHOTS || onPhone(page)) return;
  const size = page.viewportSize()!;
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => void (document.documentElement.dataset.theme = value), theme);
      await page.waitForTimeout(450);
      await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png` });
    }
  }
  await page.evaluate(() => void (document.documentElement.dataset.theme = "light"));
  await page.setViewportSize(size);
}

// The badge of `next dev` lies over the bottom of the sheets.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none }";
      document.head.append(style);
    });
  }),
);

/** The API as the page reaches it, with its session. */
const api = <T,>(page: Page, path: string, method = "GET", body?: unknown) =>
  page.evaluate(
    async ([url, verb, sent]) => {
      const response = await fetch(`/api/proxy${url}`, {
        method: verb,
        headers: { "Content-Type": "application/json" },
        body: sent === undefined ? undefined : JSON.stringify(sent),
      });
      if (!response.ok) throw new Error(`${verb} ${url} answered ${response.status}`);
      return response.status === 204 ? null : response.json();
    },
    [path, method, body] as const,
  ) as Promise<T>;

interface Listed {
  id: string;
  items: { id: string; name: string; status: string; transaction_id: string | null }[];
}
const saved = async (page: Page) => (await api<Listed[]>(page, "/me/hub/lists"))[0]!;
const expenses = (page: Page) => {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return api<Record<string, unknown>>(page, `/me/hub/finance-overview?period=${month}`);
};

const paste = (page: Page, text: string) =>
  page.getByLabel("Agrega algo que quieras comprar").evaluate((input, value) => {
    const data = new DataTransfer();
    data.setData("text", value);
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test("a list is made, filled, bought, paid once and survives the module going off", async ({ page }, info) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  const failures: string[] = [];
  page.on("pageerror", (error) => {
    // How WebKit tells of a request that a `goto` below cut short.
    if (!error.message.includes("access control checks")) failures.push(error.message);
  });
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") calls.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  const sent = (pattern: RegExp) => calls.filter((call) => pattern.test(call)).length;
  const sheet = page.getByRole("dialog");
  const toast = page.getByRole("status").filter({ has: page.getByRole("button", { name: "Cerrar" }) });

  await join(page, `lists-${info.project.name}-${Date.now()}@example.com`);
  await openModule(page, "Espacio", "Listas");
  await expect(page.getByRole("heading", { name: "Tu primera lista" })).toBeVisible();
  await expectSound(page, WIDTHS);
  await shot(page, "1-vacio");

  await page.getByRole("button", { name: "Crear una lista" }).click();
  await sheet.getByLabel("Nombre").fill("Compras");
  await expectSound(page, WIDTHS);
  await shot(page, "2-nueva");
  await sheet.getByRole("button", { name: "Crear lista" }).click();
  await expect(sheet).toHaveCount(0);
  const list = page.getByRole("region", { name: "Compras", exact: true });
  await expect(list.getByRole("heading", { name: "Lista vacía" })).toBeVisible();
  await expect(page).toHaveURL(/lista=/);

  // Enter keeps the cursor for the next one.
  const field = page.getByLabel("Agrega algo que quieras comprar");
  await field.click();
  for (const name of ["Lámpara de escritorio", "Juego de sábanas", "Cable USB-C largo"]) {
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
  }
  await expect(field).toBeFocused();
  await expect(list.getByRole("checkbox")).toHaveCount(3);
  await expect(list.getByRole("checkbox", { disabled: true })).toHaveCount(0);

  // 62 lines are one call, and one Undo.
  const before = sent(/POST .*\/items$/);
  await paste(page, Array.from({ length: 62 }, (_, i) => `- Cosa ${i + 1}`).join("\n\n"));
  await expect(toast).toContainText("Se agregaron 62");
  await expect(list.getByRole("radio", { name: "Por comprar 65" })).toBeVisible();
  expect(sent(/POST .*\/items$/) - before).toBe(1);
  expect((await saved(page)).items).toHaveLength(65);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(list.getByRole("radio", { name: "Por comprar 3" })).toBeVisible();
  await expect.poll(async () => (await saved(page)).items.length).toBe(3);

  for (const [name, price, group] of [
    ["Lámpara de escritorio", "89000", "Habitación"], ["Juego de sábanas", "145000", "Habitación"],
  ]) {
    await list.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await sheet.getByLabel("Precio aproximado (opcional)").fill(price);
    await sheet.getByLabel("Grupo (opcional)").fill(group);
    await sheet.getByRole("radio", { name: "Alta" }).click();
    if (price === "89000") {
      await sheet.getByLabel("Enlace (opcional)").fill("tienda.example/lampara");
      await expectSound(page, WIDTHS);
      await shot(page, "3-editar");
    }
    await sheet.getByRole("button", { name: "Guardar" }).click();
    await expect(sheet).toHaveCount(0);
  }
  await expect(list).toContainText(/\$\s234\.000\s*por comprar, sin contar 1 sin precio/);
  await expectSound(page, WIDTHS);
  await shot(page, "4-compras");

  // Bought, and its expense recorded: one movement, however fast it is pressed.
  const money = JSON.stringify(await expenses(page));
  await list.getByRole("checkbox", { name: "Comprado: Lámpara de escritorio" }).click();
  await expect(toast).toContainText("Comprado");
  await expect(list).toContainText(/\$\s145\.000\s*por comprar/);
  await shot(page, "5-comprado");
  await list.getByRole("radio", { name: "Comprado 1" }).click();
  await list.getByRole("button", { name: /^Lámpara/ }).click();
  await sheet.getByRole("button", { name: "Registrar gasto" }).click();
  await expect(sheet.getByLabel("Monto")).toHaveValue("89.000");
  await expect(sheet.getByLabel("Descripción (opcional)")).toHaveValue("Lámpara de escritorio");
  await sheet.getByRole("radio", { name: "Hogar" }).or(sheet.getByRole("radio", { name: "Comida" })).first().click();
  await expectSound(page, WIDTHS);
  await shot(page, "6-gasto");
  await sheet.getByRole("button", { name: "Agregar", exact: true }).dblclick();
  await expect(sheet).toHaveCount(0);
  await expect(list).toContainText("Gasto registrado");
  expect(sent(/POST .*\/me\/transactions$/)).toBe(1);
  const after = JSON.stringify(await expenses(page));
  expect(after).not.toBe(money);
  expect(after).toContain("89000");
  expect(after).not.toContain("178000");

  // The movement goes, the thing stays bought.
  const [bought] = (await saved(page)).items.filter(({ status }) => status === "done");
  expect(bought.transaction_id).not.toBeNull();
  await api(page, `/me/transactions/${bought.transaction_id}`, "DELETE");
  await page.reload({ waitUntil: "networkidle" });
  await list.getByRole("radio", { name: "Comprado 1" }).click();
  await expect(list).toContainText("Lámpara de escritorio");
  await expect(list).not.toContainText("Gasto registrado");

  // Taken away and brought back; then for real, by leaving.
  await list.getByRole("radio", { name: /^Por comprar/ }).click();
  const take = async () => {
    await list.getByRole("button", { name: /^Cable/ }).click();
    await sheet.getByRole("button", { name: "Quitar" }).click();
    await expect(list.getByRole("button", { name: /^Cable/ })).toHaveCount(0);
  };
  await take();
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(list.getByRole("button", { name: /^Cable/ })).toBeVisible();
  expect(sent(/DELETE .*\/items\//)).toBe(62);
  await take();
  await openModule(page, "Espacio", "Viajes");
  await expect.poll(async () => (await saved(page)).items.length).toBe(2);

  // Without the module it is nowhere; with it again, all is there.
  await page.goto("/ajustes/modulos", { waitUntil: "networkidle" });
  const off = page.waitForResponse((r) => r.request().method() === "PUT");
  await page.getByRole("switch", { name: "Listas" }).click();
  expect((await off).status()).toBe(204);
  // The page is still taking the change in, which can cut this short.
  await expect(async () => {
    await page.goto("/personal/listas", { waitUntil: "networkidle" });
  }).toPass();
  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  await menu.getByRole("button", { name: "Espacio" }).click();
  await expect(page.getByRole("link", { name: "Viajes" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Listas" }).filter({ visible: true })).toHaveCount(0);
  if (onPhone(page)) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Activar" }).click();
  await expect(page.getByRole("button", { name: /Compras/ }).first()).toBeVisible();
  expect(failures).toEqual([]);
});

test("on a computer one list gives way to another", async ({ page }, info) => {
  test.skip(onPhone(page), "On a phone a list is closed before opening another");
  await join(page, `lists-switch-${info.project.name}-${Date.now()}@example.com`);
  for (const name of ["Compras", "Ideas"]) {
    await api(page, "/me/hub/lists", "POST", { name, kind: "plain", icon: "cart" });
  }
  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await openModule(page, "Espacio", "Listas");
  for (const name of ["Compras", "Ideas", "Compras", "Ideas"]) {
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
    const other = name === "Ideas" ? "Compras" : "Ideas";
    await expect(page.getByRole("region", { name: other, exact: true })).toHaveCount(0);
  }

  await page.getByRole("button", { name: "Nueva lista" }).click();
  await page.getByRole("dialog").getByLabel("Nombre").fill("Regalos");
  await page.getByRole("button", { name: "Crear lista" }).click();
  await expect(page.getByRole("region", { name: "Regalos", exact: true })).toBeVisible();

  // All of them took one step.
  await page.goBack();
  await expect(page).toHaveURL(/\/personal\/listas$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/personal\/gym$/);
});

test("the hardest lists neither cut nor overflow, and stay quick", async ({ page }, info) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(20_000);
  await join(page, `lists-worst-${info.project.name}-${Date.now()}@example.com`);
  const make = (name: string, kind: string, icon: string) =>
    api<Listed>(page, "/me/hub/lists", "POST", { name, kind, icon });
  const big = await make("Cosasparalacasanuevaquetodavíanosésivamosacomprarono".slice(0, 60), "buy", "cart");
  const fill = (id: string, items: unknown[]) => api(page, `/me/hub/lists/${id}/items`, "POST", { items });
  for (let part = 0; part < 5; part++) {
    await fill(big.id, Array.from({ length: part === 4 ? 198 : 200 }, (_, i) => ({
      name: `Artículo ${part * 200 + i}`, price_minor: 128_450_000,
      group_name: ["Hogar", "Otro", null][i % 3],
    })));
  }
  await fill(big.id, [
    {
      name: "x".repeat(200), price_minor: 128_450_000, priority: "high",
      group_name: "Mueblesgrandesyelectrodomésticosparalasalaprincipalycocina", note: "n".repeat(500),
    },
    { name: "Mueble modular de madera con seis cajones y patas ajustables ".repeat(4).slice(0, 200).trim(), price_minor: 9_007_199_254_740 },
  ]);
  const watch = await make("Series y películas", "watch", "tv");
  await fill(watch.id, [
    { name: "La casa del faro", status: "doing", note: "Temporada 2, capítulo 4", group_name: "Series" },
    { name: "Norte sin mapa", group_name: "Películas" }, { name: "Cartas 🎬", group_name: null },
  ]);
  await make("🎮", "plain", "game");

  const start = Date.now();
  await page.goto(`/personal/listas?lista=${big.id}`, { waitUntil: "networkidle" });
  await expect(page.getByRole("checkbox")).toHaveCount(1000);
  info.annotations.push({ type: "1,000 items on screen, ms", description: String(Date.now() - start) });
  const overflowing = () =>
    page.evaluate(() => {
      const wider = (el: Element) => el.scrollWidth > el.clientWidth + 1;
      return [...document.querySelectorAll("main h1, main h2, main li button, main p, main header")]
        .filter((el) => (el as HTMLElement).checkVisibility() && wider(el))
        .map((el) => el.textContent!.slice(0, 60));
    });
  const size = page.viewportSize()!;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    expect(await overflowing(), `cut at ${width}`).toEqual([]);
  }
  await page.setViewportSize(size);
  await expectSound(page, WIDTHS);
  await shot(page, "7-dificil");

  const ticked = Date.now();
  await page.getByRole("checkbox", { name: "Comprado: Artículo 801", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Comprado: Artículo 801", exact: true })).toHaveCount(0);
  info.annotations.push({ type: "tick among 1,000, ms", description: String(Date.now() - ticked) });

  await page.goto(`/personal/listas?lista=${watch.id}`, { waitUntil: "networkidle" });
  await expect(page.getByRole("region", { name: "En curso" })).toContainText("La casa del faro");
  await shot(page, "8-series");
  await page.goto("/personal/listas", { waitUntil: "networkidle" });
  await expectSound(page, WIDTHS);
  await shot(page, "9-listas");

  // Back closes the list, and reloading keeps it.
  await page.getByRole("button", { name: /^Series y películas/ }).click();
  await expect(page.getByRole("heading", { name: "Series y películas" })).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Series y películas" })).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/lista=/);
  await expect(page.getByRole("button", { name: /^Series y películas/ })).toBeVisible();

  // Looked for in all of them, without accents.
  await page.getByLabel("Buscar en tus listas").fill("ARTICULO 77");
  await expect(page.getByRole("list", { name: "Resultados" }).getByRole("button")).toHaveCount(11);
});

test("everything can be done without a mouse", async ({ page }, info) => {
  test.skip(onPhone(page), "a phone has no keyboard");
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  await join(page, `lists-keys-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/personal/listas", { waitUntil: "networkidle" });
  const key = (name: string) => page.keyboard.press(name);
  const tabTo = async (target: ReturnType<Page["getByRole"]>) => {
    for (let i = 0; i < 40; i++) {
      if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
      await key("Tab");
    }
    throw new Error("Tab never got there");
  };
  await tabTo(page.getByRole("button", { name: "Nueva lista" }));
  await key("Enter");
  const sheet = page.getByRole("dialog");
  await tabTo(sheet.getByLabel("Nombre"));
  await page.keyboard.type("Compras");
  await key("Tab");
  await expect(sheet.getByRole("radio", { name: /Para comprar/ })).toBeFocused();
  await key("ArrowDown");
  await key("ArrowUp");
  await key("Enter");
  await expect(sheet).toHaveCount(0);
  await tabTo(page.getByLabel("Agrega algo que quieras comprar"));
  for (const name of ["Uno", "Dos"]) {
    await page.keyboard.type(name);
    await key("Enter");
  }
  await expect(page.getByRole("checkbox", { disabled: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await tabTo(page.getByRole("checkbox", { name: "Comprado: Dos" }));
  await key("Space");
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: "Comprado: Uno" })).toBeFocused();
  await key("Tab");
  await key("Enter");
  await expect(sheet.getByLabel("Nombre")).toHaveValue("Uno");
  await key("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Uno/ })).toBeFocused();
});
