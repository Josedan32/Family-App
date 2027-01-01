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

interface Saved { id: string; title: string; body: string; area_id: string | null; pinned: boolean }
const notes = (page: Page) => api<Saved[]>(page, "/me/hub/notes");
const note = (page: Page, id: string) => api<Saved>(page, `/me/hub/notes/${id}`);
const write = (page: Page, fields: object) => api<Saved>(page, "/me/hub/notes", "POST", fields);
const makeArea = (page: Page, name: string, icon: string) =>
  api<{ id: string }>(page, "/me/hub/areas", "POST", { name, icon });

const title = (page: Page) => page.getByRole("textbox", { name: "Título" });
const text = (page: Page) => page.getByRole("textbox", { name: "Texto de la nota" });
const said = (page: Page) => page.locator("[data-save]");
const goTo = (page: Page, search = "") =>
  expect(async () => {
    await page.goto(`/personal/notas${search}`);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })
      .or(page.getByRole("button", { name: "Volver" })).first()).toBeVisible({ timeout: 8_000 });
  }).toPass();

const NETWORKS = `Lo que entra en el parcial del **14 de enero**.

## Las capas

1. Física: cables y señales.
2. Enlace: tramas y direcciones MAC.
3. Red: paquetes y direcciones IP.
4. Transporte: \`TCP\` confirma, \`UDP\` no.

## Por repasar

- [x] Máscaras de subred
- [ ] Tablas de enrutamiento
- [ ] Diferencia entre hub y switch

## Enlaces

- [Guía del curso](https://curso.example/redes)
- Ejercicios de la clase 6`;

async function fill(page: Page) {
  const areas: Record<string, string> = {};
  for (const [name, icon] of [
    ["Universidad", "study"], ["Trabajo", "work"], ["Programación", "laptop"],
    ["Personal", "person"], ["Experiencias", "sparkle"], ["Entretenimiento", "popcorn"],
  ] as const) areas[name] = (await makeArea(page, name, icon)).id;
  for (const [name, area, group_name, body, pinned] of [
    ["Juegos para dos", "Entretenimiento", null, "Los que mejor nos han salido."],
    ["Quitar manchas de café", "Personal", "Tips", "Agua fría apenas pase."],
    ["Bases de datos: normalización", "Universidad", "Semestre 4", "Primera forma: un solo valor por celda."],
    ["Ideas para la sala", null, null, "Una repisa larga junto a la ventana."],
    ["Estadística: fórmulas", "Universidad", "Semestre 5", "**Media:** suma de los datos entre la cantidad."],
    ["Reunión de equipo", "Trabajo", null, "Revisar la propuesta el martes.\n\n- Ana prepara los números\n- Yo llevo la demo"],
    ["Lanzar una página web", "Programación", "Guías", "- [x] Dominio comprado\n- [ ] Probar en un celular lento", true],
    ["Pasta con limón", "Personal", "Recetas", "Para dos personas, 20 minutos."],
    ["Redes: capas y protocolos", "Universidad", "Semestre 5", NETWORKS, true],
  ] as const) await write(page, { title: name, area_id: area && areas[area], group_name, body, pinned });
  return areas;
}

test("a note is written, kept as it was, moved, found, and comes back when deleted", async ({ page }, info) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  const failures: string[] = [];
  page.on("pageerror", (error) => {
    // WebKit's complaint about the reloading of `next dev`, cut by a navigation.
    if (!error.message.includes("hot-update")) failures.push(error.message);
  });
  await join(page, `notes-${info.project.name}-${Date.now()}@example.com`);
  await openModule(page, "Espacio", "Notas");
  await expect(page.getByRole("heading", { name: "Tu primera nota" })).toBeVisible();
  await expectSound(page, WIDTHS);
  await shot(page, "1-vacio");

  // Born at the first letter, and only once.
  await page.getByRole("button", { name: "Nueva nota" }).click();
  await expect(title(page)).toBeFocused();
  expect(await notes(page)).toHaveLength(0);
  await page.keyboard.type("Pasta");
  await page.keyboard.press("Enter");
  await expect(text(page)).toBeFocused();
  await page.keyboard.type("Para dos");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Ingredientes");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Casillas" }).click();
  await page.keyboard.type("Limón");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Negrita" }).click();
  await page.keyboard.type("Queso");
  await expect(said(page)).toHaveText("Guardando…");
  await expect(said(page)).toHaveText("Guardado");
  const [only, ...rest] = await notes(page);
  expect(rest).toEqual([]);
  const kept = await note(page, only.id);
  expect(kept.body).toBe("Para dos\n\n## Ingredientes\n\n- [ ] Limón\n- [ ] **Queso**");
  await page.getByRole("checkbox", { name: "Limón" }).check();
  await expect.poll(async () => (await note(page, only.id)).body).toContain("- [x] Limón");

  // Opening it and leaving saves nothing.
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/me/hub/")) sent.push(request.url());
  });
  await page.reload();
  await expect(text(page)).toContainText("Queso");
  await expect(page.getByRole("checkbox", { name: "Limón" })).toBeChecked();
  if (onPhone(page)) await page.getByRole("button", { name: "Volver", exact: true }).click();
  await page.waitForTimeout(1_500);
  expect(sent).toEqual([]);

  await fill(page);
  await goTo(page);
  await expect(page.getByRole("region", { name: "Fijadas" })).toContainText("Redes: capas y protocolos");
  await expectSound(page, WIDTHS);
  await shot(page, "2-inicio");

  // By words without accents, and not by wildcards.
  const search = page.getByRole("searchbox", { name: "Buscar en tus notas" });
  await search.fill("guia");
  await expect(page.getByRole("region", { name: "Resultados" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.locator("mark")).toHaveText("Guía");
  await shot(page, "3-buscar");
  await search.fill("%");
  await expect(page.getByText("Nada coincide con «%».")).toBeVisible();
  await search.fill("");

  await page.locator("[data-area]", { hasText: "Universidad" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Universidad" })).toBeFocused();
  await expect(page.getByRole("region", { name: /Semestre/ })).toHaveCount(2);
  await shot(page, "4-area");
  await page.locator("[data-note]", { hasText: "Redes" }).click();
  await expect(text(page)).toContainText("Máscaras de subred");
  await expectSound(page, WIDTHS);
  await shot(page, "5-nota");
  await text(page).getByRole("paragraph").filter({ hasText: "Tablas" }).click();
  await expect(page.getByRole("group", { name: "Formato" })).toBeVisible();
  // Touching it is not writing.
  await expect(said(page)).toHaveText("Guardado");
  await shot(page, "6-escribir");

  await page.getByRole("button", { name: "Opciones de la nota" }).click();
  const move = page.getByRole("dialog", { name: "Mover la nota" });
  await shot(page, "7-mover");
  await move.getByRole("button", { name: "Personal" }).click();
  await move.getByRole("button", { name: "Recetas" }).click();
  await move.getByRole("button", { name: "Guardar" }).click();
  await expect(move).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Personal · Recetas" })).toBeVisible();

  // Back closes the note and then the area.
  await page.goBack();
  await expect(page.locator("[data-note]", { hasText: "Redes" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Notas" })).toBeVisible();
  await page.locator("[data-area]", { hasText: "Personal" }).click();
  await page.locator("[data-note]", { hasText: "Redes" }).click();

  await page.getByRole("button", { name: "Opciones de la nota" }).click();
  await move.getByRole("button", { name: "Borrar nota" }).click();
  await expect(page.locator("[data-note]", { hasText: "Redes" })).toHaveCount(0);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(title(page)).toHaveValue("Redes: capas y protocolos");
  if (onPhone(page)) await page.getByRole("button", { name: "Volver", exact: true }).click();

  // Deleting an area deletes no note.
  await page.getByRole("button", { name: "Editar el área" }).click();
  const edit = page.getByRole("dialog", { name: "Editar el área" });
  await shot(page, "8-editar-area");
  const before = (await notes(page)).length;
  await edit.getByRole("button", { name: "Borrar área" }).click();
  await expect(page.getByText("Área borrada. Sus notas siguen en Sin área")).toBeVisible();
  await expect(page.locator('[data-area="ninguna"]')).toContainText("5 notas");
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Personal" })).toBeVisible();
  expect(await notes(page)).toHaveLength(before);

  // Off, it leaves the menus and keeps everything.
  const menu = async (on: boolean) => {
    await api(page, "/modules/notes", "PUT", { enabled: on });
    await expect(async () => {
      await page.goto("/personal/listas");
    }).toPass();
    if (onPhone(page)) await page.getByRole("button", { name: "Espacio" }).click();
    await expect(page.getByRole("link", { name: "Listas" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Notas", exact: true })).toHaveCount(on ? 1 : 0);
  };
  await menu(false);
  await menu(true);
  expect(await notes(page)).toHaveLength(before);
  expect(failures).toEqual([]);
});

test("two screens and no connection never lose what was written", async ({ page, context }, info) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await join(page, `notes2-${info.project.name}-${Date.now()}@example.com`);
  const { id } = await write(page, { title: "Redes", body: "uno" });
  await goTo(page, `?nota=${id}`);
  const other = await context.newPage();
  other.setDefaultTimeout(15_000);
  await goTo(other, `?nota=${id}`);
  const type = async (on: Page, words: string) => {
    await text(on).click();
    await on.keyboard.press("Control+End");
    await on.keyboard.type(words);
  };

  await type(page, " de la primera");
  await expect(said(page)).toHaveText("Guardado");
  await type(other, " de la segunda");
  const ask = other.getByRole("dialog", { name: "Hay otra versión" });
  await expect(ask).toContainText("uno de la primera");
  await expectSound(other, [360, 1440]);
  await shot(other, "9-otra-version");
  expect((await note(page, id)).body).toBe("uno de la primera");
  await ask.getByRole("button", { name: "Guardar la mía como nota nueva" }).click();
  await expect(text(other)).toHaveText("uno de la segunda");
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  const bodies = await Promise.all((await notes(page)).map((one) => note(page, one.id)));
  expect(bodies.map(({ body }) => body).sort()).toEqual(["uno de la primera", "uno de la segunda"]);
  await other.close();

  await context.setOffline(true);
  await type(page, " sin red");
  await expect(page.getByText("No se pudo guardar")).toBeVisible();
  await shot(page, "10-sin-red");
  await type(page, " y sigo");
  await expect(page.getByText("No se pudo guardar")).toBeVisible();
  await context.setOffline(false);
  const retry = page.getByRole("button", { name: "Reintentar" });
  if (await retry.isVisible()) await retry.click().catch(() => undefined);
  await expect(said(page)).toHaveText("Guardado");
  expect((await note(page, id)).body).toBe("uno de la primera sin red y sigo");
});

test("the hardest notes fit, and nothing pasted is dangerous", async ({ page }, info) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(20_000);
  await join(page, `notes3-${info.project.name}-${Date.now()}@example.com`);
  const { id: area } = await makeArea(page, "Recomendacionesdeamigosquenoquieroolvidarnuncajamas", "heart");
  const long = `https://curso.example/${"una-direccion-larguisima-".repeat(8)}fin`;
  const { id } = await write(page, {
    title: "Apuntes completos de la clase sobre enrutamiento ".repeat(5).slice(0, 199).trim(),
    area_id: area, group_name: "Semestre 5 y materias que quedaron pendientes de antes",
    body: `${long}\n\n[${long}](${long})\n\n\`${"x".repeat(300)}\`\n\n- [ ] ${"palabra ".repeat(40)}\n- [x] Otra`,
    pinned: true,
  });
  // As many as one member can have, less a few.
  const names = Array.from({ length: 1_990 }, (_, at) => at);
  const next = async (): Promise<void> => {
    const at = names.pop();
    if (at === undefined) return;
    const data = { title: `Nota ${at}`, body: "Texto", area_id: at % 2 ? area : null };
    expect((await page.request.post("/api/proxy/me/hub/notes", { data })).status()).toBe(201);
    return next();
  };
  await Promise.all(Array.from({ length: 12 }, next));

  await goTo(page);
  await expect(page.locator('[data-area="ninguna"]')).toContainText("995 notas");
  await expectSound(page, WIDTHS);
  await shot(page, "11-dificil-inicio");
  await page.locator(`[data-area="${area}"]`).click();
  await expect(page.getByRole("button", { name: /Ver más/ })).toBeVisible();
  await expectSound(page, [360, 768, 1440]);
  await goTo(page, `?nota=${id}`);
  await expect(text(page)).toContainText("palabra");
  await expectSound(page, WIDTHS);
  await shot(page, "12-dificil-nota");

  await text(page).evaluate((target) => {
    const data = new DataTransfer();
    data.setData("text/html", '<p>Pegado<img src=x onerror="window.bad=1"><script>window.bad=1</script> <a href="javascript:window.bad=1">enlace</a></p>');
    data.setData("text/plain", "Pegado enlace");
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(said(page)).toHaveText("Guardado");
  const { body } = await note(page, id);
  expect(body).toContain("Pegado");
  expect(body).not.toMatch(/javascript:|<script|onerror/);
  expect(await page.evaluate(() => "bad" in window)).toBe(false);
});
