import { expect, test, type Page } from "@playwright/test";

import { expectSound, join, onPhone, openModule } from "./helpers";

const SHOTS = process.env.E2E_SHOTS;
const WIDTHS = [360, 390, 768, 1440];

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const size = page.viewportSize()!;
  const width = onPhone(page) ? size.width : 1440;
  if (!onPhone(page)) await page.setViewportSize({ width, height: 900 });
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => void (document.documentElement.dataset.theme = value), theme);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png` });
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

interface Block { type: string; attrs?: object; content?: Block[]; marks?: object[]; text?: string }
interface Saved {
  id: string; title: string; icon: string | null; content: Block; parent_id: string | null;
  area_id: string | null; position: number; pinned: boolean; edited_at: string;
}
type Change = { note: Saved; parents: Saved[] };
const notes = (page: Page) => api<Saved[]>(page, "/me/hub/notes");
const note = (page: Page, id: string) => api<Saved>(page, `/me/hub/notes/${id}`);
const write = async (page: Page, { content, ...fields }: Partial<Saved>) => {
  const body = { ...fields, ...(content && { content }), id: crypto.randomUUID() };
  return (await api<Change>(page, "/me/hub/notes", "POST", body)).note;
};
const makeArea = (page: Page, name: string, icon: string) =>
  api<{ id: string }>(page, "/me/hub/areas", "POST", { name, icon });

const t = (text: string, ...marks: object[]): Block => ({ type: "text", text, ...(marks.length && { marks }) });
const p = (...content: (string | Block)[]): Block => ({
  type: "paragraph", content: content.map((one) => (typeof one === "string" ? t(one) : one)),
});
const h = (level: number, text: string): Block => ({ type: "heading", attrs: { level }, content: [t(text)] });
const box = (text: string, checked = false): Block => ({ type: "taskItem", attrs: { checked }, content: [p(text)] });
const list = (type: string, ...items: Block[]): Block => ({
  type, content: items.map((one) => (one.type === "taskItem" ? one : { type: "listItem", content: [one] })),
});
const doc = (...content: Block[]): Block => ({ type: "doc", attrs: { version: 1 }, content });
const cell = (type: string, text: string): Block => ({ type, content: [text ? p(text) : { type: "paragraph" }] });
const row = (type: string, texts: string[], bg?: string): Block => ({
  type: "tableRow", ...(bg && { attrs: { bg } }), content: texts.map((one) => cell(type, one)),
});

const title = (page: Page) => page.getByRole("textbox", { name: "Título" });
const text = (page: Page) => page.getByRole("textbox", { name: "Texto de la página" });
const said = (page: Page) => page.locator("[data-save]");
const leaf = (page: Page, name: string) => page.locator("[data-note]", { hasText: name });
const menuItem = (page: Page, name: string) =>
  page.getByRole("menuitem", { name }).or(page.getByRole("menuitemradio", { name })).first();
const goTo = (page: Page, search = "") =>
  expect(async () => {
    await page.goto(`/personal/notas${search}`);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first())
      .toBeVisible({ timeout: 8_000 });
  }).toPass();

/** One of each block, mark and color, with two pages inside. */
const everything = (inside: string[], mention: string) => doc(
  p("Lo que entra en el parcial del ", t("14 de enero", { type: "bold" }), ". Ver también ",
    { type: "pageMention", attrs: { id: mention } }, "."),
  {
    type: "callout", attrs: { color: "yellow", icon: "lightbulb" },
    content: [p("El profesor dijo que la ", t("guía", { type: "highlight", attrs: { color: "green" } }), " trae los ejercicios.")],
  },
  h(1, "Las capas"),
  p(t("Cursiva", { type: "italic" }), ", ", t("subrayado", { type: "underline" }), ", ",
    t("tachado", { type: "strike" }), ", ", t("TCP", { type: "code" }), " y ",
    t("un enlace", { type: "link", attrs: { href: "https://curso.example/redes" } }), "."),
  {
    type: "table",
    content: [
      row("tableHeader", ["Capa", "Qué mueve", "Ejemplo"]),
      row("tableCell", ["Enlace", "Tramas", "MAC"]),
      row("tableCell", ["Red", "Paquetes", "IP"], "blue"),
    ],
  },
  h(2, "Por repasar"),
  list("taskList", box("Máscaras de subred", true), box("Tablas de enrutamiento"), box("Hub y switch")),
  {
    type: "details", attrs: { open: true },
    content: [
      { type: "detailsSummary", content: [t("Preguntas que pueden salir")] },
      { type: "detailsContent", content: [p("¿Por qué UDP no confirma?")] },
    ],
  },
  h(3, "Para no olvidar"),
  list("bulletList", p("Física"), p("Enlace")),
  list("orderedList", p("Leer"), p("Practicar")),
  { type: "blockquote", content: [p("Si no sabes dónde falla, baja una capa.")] },
  { type: "codeBlock", attrs: { language: "bash" }, content: [t("ping 10.0.0.1\ntraceroute curso.example")] },
  ...["gray", "green", "purple", "pink"].map((bg) => ({ ...p(`Con color ${bg}`), attrs: { bg } })),
  { type: "horizontalRule" },
  ...inside.map((id) => ({ type: "pageBlock", attrs: { id } })),
  { type: "paragraph" },
);

async function fill(page: Page) {
  const areas: Record<string, string> = {};
  for (const [name, icon] of [["Universidad", "study"], ["Trabajo", "work"], ["Personal", "person"]] as const) {
    areas[name] = (await makeArea(page, name, icon)).id;
  }
  const uni = await write(page, { title: "Semestre 5", icon: "book", area_id: areas.Universidad });
  const nets = await write(page, { title: "Redes", icon: "globe", parent_id: uni.id, pinned: true });
  const layers = await write(page, { title: "Capas y protocolos", icon: "cloud", parent_id: nets.id });
  const class6 = await write(page, { title: "Ejercicios de la clase 6", icon: "flask", parent_id: nets.id });
  const data = await write(page, { title: "Bases de datos", icon: "database", parent_id: uni.id });
  for (const [name, icon, area, words] of [
    ["Reunión de equipo", "📘", "Trabajo", "Revisar la propuesta el martes."],
    ["Pasta con limón", "🍳", "Personal", "Para dos personas, 20 minutos."],
    ["Viaje a la costa", "✈️", "Personal", "Salir temprano."],
  ] as const) await write(page, { title: name, icon, area_id: areas[area], content: doc(p(words)) });
  const loose = await write(page, { title: "Ideas para la sala", content: doc(p("Una repisa larga.")) });
  const { edited_at } = await note(page, nets.id);
  const content = everything([layers.id, class6.id], data.id);
  await api(page, `/me/hub/notes/${nets.id}`, "PATCH", { content, edited_at });
  return { areas, uni, nets, layers, class6, data, loose };
}

/** What it says, without whether the boxes are ticked or what each attribute is when nobody wrote it. */
const meaning = ({ type, text: words, attrs = {}, marks, content = [] }: Block): object => ({
  type, words,
  attrs: Object.entries(attrs).filter(([key, value]) => value !== null && value !== 1 && key !== "checked"),
  marks: (marks ?? []).map((one) => JSON.stringify(one)).sort(),
  content: content.map(meaning),
});

function watch(page: Page) {
  const failures: string[] = [];
  page.on("pageerror", (error) => {
    // WebKit's complaint about the reloading of `next dev`, cut by a navigation.
    if (!error.message.includes("hot-update")) failures.push(error.message);
  });
  return failures;
}

test("a page is written with blocks, and is the same when it comes back", async ({ page }, info) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const failures = watch(page);
  await join(page, `pages-${info.project.name}-${Date.now()}@example.com`);
  await openModule(page, "Espacio", "Notas");
  await expect(page.getByRole("heading", { name: "Tu primera página" })).toBeVisible();
  await expectSound(page, WIDTHS);
  await shot(page, "1-vacio");

  // The title and the text without losing a letter between them.
  await page.getByRole("button", { name: "Crear una página" }).click();
  await expect(title(page)).toBeFocused();
  await page.keyboard.type("Pasta");
  await page.keyboard.press("Enter");
  await expect(text(page)).toBeFocused();
  await page.keyboard.type("Para dos");
  await page.keyboard.press("Enter");

  // The menu of "/", without accents and with spaces.
  await page.keyboard.type("/titulo med");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ingredientes");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/casi");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Limón");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Queso");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.getByRole("listbox", { name: "Agregar un bloque" })).toBeVisible();
  await shot(page, "4-menu-barra");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Fin");
  await expect(said(page)).toHaveText("Guardado");
  const [only, ...rest] = await notes(page);
  expect(rest).toEqual([]);
  const { content } = (await note(page, only.id)).content;
  expect(content!.map(({ type }) => type).slice(0, 4)).toEqual(["paragraph", "heading", "taskList", "paragraph"]);
  expect(JSON.stringify(content)).toContain('"Fin"');

  // A page inside, from the text, and back to where it was.
  await page.keyboard.press("Enter");
  await page.keyboard.type("/pagina");
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveValue("");
  await expect(title(page)).toBeFocused();
  await page.keyboard.type("Variaciones");
  await expect(said(page)).toHaveText("Guardado");
  await page.goBack();
  await expect(title(page)).toHaveValue("Pasta");
  await expect(text(page).getByRole("link", { name: "Variaciones" })).toBeVisible();

  const { nets, layers } = await fill(page);
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/me/hub/")) sent.push(request.url());
  });
  await goTo(page);
  if (onPhone(page)) await expect(page.getByRole("region", { name: "Favoritas" })).toContainText("Redes");
  await expectSound(page, WIDTHS);

  // All there is, opened and closed: nothing is saved, and it is the same.
  const before = await note(page, nets.id);
  await goTo(page, `?nota=${nets.id}`);
  await expect(text(page)).toContainText("traceroute");
  await expectSound(page, WIDTHS);
  await shot(page, "3-pagina");
  await page.waitForTimeout(1_500);
  await text(page).getByRole("paragraph").filter({ hasText: "Hub y switch" }).click();
  await expect(said(page)).toHaveText("Guardado");
  expect(sent).toEqual([]);
  expect(await note(page, nets.id)).toEqual(before);
  await page.mouse.move(0, 0);

  // A box does not need the text, and its page keeps all the rest.
  await page.getByRole("checkbox", { name: "Hub y switch" }).check();
  await expect(said(page)).toHaveText("Guardado");
  const after = await note(page, nets.id);
  expect(meaning(after.content)).toEqual(meaning(before.content));

  // The block of a page goes to the trash with it, and both come back.
  const inside = text(page).getByRole("link", { name: "Capas y protocolos" });
  await text(page).getByText("Con color pink").click();
  await page.keyboard.press("End");
  // The line, the gap after it, and the block.
  for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Delete");
  await expect(inside).toHaveCount(0);
  await expect(page.getByText("«Capas y protocolos» pasó a la papelera")).toBeVisible();
  await expect(said(page)).toHaveText("Guardado");
  await expect.poll(async () => (await notes(page)).some(({ id }) => id === layers.id)).toBe(false);
  await page.getByRole("button", { name: "Deshacer", exact: true }).last().click();
  await expect(inside).toBeVisible();
  await expect.poll(async () => (await notes(page)).some(({ id }) => id === layers.id)).toBe(true);
  expect(failures).toEqual([]);
});

test("the pages are moved, found, deleted and recovered", async ({ page }, info) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const failures = watch(page);
  await join(page, `tree-${info.project.name}-${Date.now()}@example.com`);
  const { areas, uni, nets, layers, loose } = await fill(page);
  await goTo(page);
  await expect(leaf(page, "Semestre 5")).toBeVisible();
  const branch = page.getByRole("button", { name: "Abrir Semestre 5" });
  if (await branch.isVisible()) await branch.click();
  await expect(leaf(page, "Bases de datos")).toBeVisible();
  await page.reload();
  await expect(leaf(page, "Bases de datos")).toBeVisible();
  await expectSound(page, WIDTHS);
  await shot(page, "2-arbol");

  // By words without accents, and not by wildcards.
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Buscar" });
  await search.getByRole("searchbox").fill("guia");
  await expect(search.locator("mark")).toHaveText("guía");
  await expectSound(page, WIDTHS);
  await shot(page, "6-buscar");
  await search.getByRole("searchbox").fill("%");
  await expect(search.getByText("Nada con «%».")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);

  await page.getByRole("button", { name: "Opciones de Ideas para la sala" }).click();
  await shot(page, "5-opciones");
  await menuItem(page, "Mover a").click();
  const move = page.getByRole("dialog", { name: "Mover a" });
  await expectSound(page, WIDTHS);
  await shot(page, "7-mover");
  await move.getByRole("button", { name: "Personal", exact: true }).click();
  await expect(move).toHaveCount(0);
  expect((await note(page, loose.id)).area_id).toBe(areas.Personal);

  // With the mouse: over the edge of another, before it, and over the middle, inside.
  if (!onPhone(page)) {
    const pasta = leaf(page, "Pasta con limón");
    await leaf(page, "Ideas para la sala").dragTo(pasta, { targetPosition: { x: 40, y: 3 } });
    await expect.poll(async () => (await notes(page)).filter(({ area_id }) => area_id === areas.Personal)
      .sort((a, b) => a.position - b.position).map((one) => one.title))
      .toEqual(["Ideas para la sala", "Pasta con limón", "Viaje a la costa"]);
    await leaf(page, "Ideas para la sala").dragTo(pasta);
    await expect.poll(async () => (await note(page, loose.id)).parent_id).not.toBeNull();
  }

  // Each level is a step back.
  await goTo(page, `?nota=${nets.id}`);
  await expect(title(page)).toHaveValue("Redes");
  await text(page).getByRole("link", { name: "Capas y protocolos" }).click();
  await expect(title(page)).toHaveValue("Capas y protocolos");
  await page.goBack();
  await expect(title(page)).toHaveValue("Redes");

  // All of a branch, and all of it back as it was.
  const before = (await notes(page)).sort((a, b) => a.id.localeCompare(b.id));
  await goTo(page);
  await page.getByRole("button", { name: "Opciones de Semestre 5" }).click();
  await menuItem(page, "Borrar").click();
  await expect(page.getByText("Página y 4 adentro, a la papelera")).toBeVisible();
  const ids = [uni.id, nets.id, layers.id];
  expect((await notes(page)).filter(({ id }) => ids.includes(id))).toEqual([]);
  await page.getByRole("button", { name: "Papelera" }).click();
  const trash = page.getByRole("dialog", { name: "Papelera" });
  await expect(trash.getByText("Semestre 5")).toBeVisible();
  await expectSound(page, WIDTHS);
  await shot(page, "8-papelera");
  await trash.getByRole("button", { name: "Recuperar Semestre 5" }).click();
  await expect(trash.getByText("Está vacía.")).toBeVisible();
  expect((await notes(page)).sort((a, b) => a.id.localeCompare(b.id))).toEqual(before);
  await page.keyboard.press("Escape");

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
  expect(await notes(page)).toHaveLength(before.length);
  expect(failures).toEqual([]);
});

test("the options of a block and of some words", async ({ page }, info) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  const failures = watch(page);
  await join(page, `blocks-${info.project.name}-${Date.now()}@example.com`);
  const { nets } = await fill(page);
  await goTo(page, `?nota=${nets.id}`);
  const phone = onPhone(page);
  const last = text(page).getByText("Con color gray");
  const types = async () => (await note(page, nets.id)).content.content!.map(({ type }) => type);
  const options = async (name: string) => {
    await text(page).getByText(name).click();
    if (phone) await page.getByRole("toolbar", { name: "Formato" }).getByRole("button", { name: "Opciones del bloque" }).click();
    else {
      await text(page).getByText(name).hover();
      if (process.env.DBG) await page.screenshot({ path: `${process.env.DBG}/dbg-${name}.png` });
      await page.locator(".note-handle").getByRole("button", { name: /Opciones/ }).click();
    }
    await expect(page.getByRole("menu", { name: "Opciones del bloque" })).toBeVisible();
  };
  await expect(last).toBeVisible();
  await options("Con color gray");
  await expectSound(page, [page.viewportSize()!.width]);
  await shot(page, "9-opciones-bloque");
  await menuItem(page, "Convertir en").click();
  await expect(page.getByRole("menu", { name: "Convertir en" })).toBeVisible();
  await menuItem(page, "Cita").click();
  await expect(said(page)).toHaveText("Guardado");
  expect((await types()).filter((type) => type === "blockquote")).toHaveLength(2);

  await options("Con color green");
  await menuItem(page, "Color").click();
  await menuItem(page, "Azul").click();
  await options("Con color purple");
  await menuItem(page, "Duplicar").click();
  await expect(text(page).getByText("Con color purple")).toHaveCount(2);
  await options("Con color pink");
  await menuItem(page, "Subir").click();
  await options("Tramas");
  await menuItem(page, "Agregar columna").click();
  await expect(said(page)).toHaveText("Guardado");
  const saved = JSON.stringify((await note(page, nets.id)).content);
  expect(saved).toMatch(/"bg": ?"blue"[^}]*}[^]*Con color green|Con color green/);
  expect(saved.match(/"tableHeader"/g)).toHaveLength(4);

  await text(page).getByText("Con color pink").dblclick();
  const bar = page.getByRole("toolbar", { name: phone ? "Formato" : "Formato del texto" });
  await expect(bar.getByRole("button", { name: "Negrita" })).toBeVisible();
  await shot(page, "10-seleccion");
  await bar.getByRole("button", { name: "Negrita" }).click();
  await expect(bar.getByRole("button", { name: "Negrita" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Resaltar" }).click();
  await menuItem(page, "Verde").click();
  await bar.getByRole("button", { name: "Enlace" }).click();
  const link = page.getByRole("dialog", { name: "Enlace" });
  await link.getByRole("textbox").fill("curso.example");
  await page.keyboard.press("Enter");
  await expect(link).toHaveCount(0);
  await expect(text(page).locator("strong mark, mark strong, a mark, a strong").first()).toBeVisible();
  await expect(said(page)).toHaveText("Guardado");
  expect(JSON.stringify((await note(page, nets.id)).content)).toContain("https://curso.example");

  await page.getByRole("button", { name: "Cambiar el icono" }).first().click();
  const icons = page.getByRole("dialog", { name: "Icono de la página" });
  await expectSound(page, WIDTHS);
  await icons.getByRole("button", { name: "Laboratorio" }).click();
  await expect.poll(async () => (await note(page, nets.id)).icon).toBe("flask");
  expect(failures).toEqual([]);
});

test("two screens and no connection never lose what was written", async ({ page, context }, info) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await join(page, `notes2-${info.project.name}-${Date.now()}@example.com`);
  const { id } = await write(page, { title: "Redes", content: doc(p("uno")) });
  await goTo(page, `?nota=${id}`);
  const other = await context.newPage();
  other.setDefaultTimeout(15_000);
  await goTo(other, `?nota=${id}`);
  const type = async (on: Page, words: string) => {
    await text(on).getByText("uno").click();
    await on.keyboard.press("End");
    await on.keyboard.type(words);
  };
  const wordsOf = async (one: string) =>
    (await note(page, one)).content.content!.flatMap(({ content = [] }) => content.map((word) => word.text)).join("");

  await type(page, " de la primera");
  await expect(said(page)).toHaveText("Guardado");
  // A page made meanwhile inside of it is not for the other to throw away.
  const child = await write(page, { title: "Adentro", parent_id: id });
  await type(other, " de la segunda");
  const ask = other.getByRole("dialog", { name: "Hay otra versión" });
  await expect(ask).toContainText("uno de la primera");
  await expectSound(other, [360, 1440]);
  await shot(other, "11-otra-version");
  expect(await wordsOf(id)).toBe("uno de la primera");
  await ask.getByRole("button", { name: "Guardar la mía como página nueva" }).click();
  await expect(text(other)).toHaveText("uno de la segunda");
  await expect.poll(async () => (await notes(page)).length).toBe(3);
  expect((await notes(page)).some((one) => one.id === child.id && one.parent_id === id)).toBe(true);
  expect(await wordsOf(id)).toBe("uno de la primera");
  await other.close();
  await page.reload();
  await expect(text(page)).toContainText("uno");

  await context.setOffline(true);
  await type(page, " sin red");
  await expect(page.getByText("No se pudo guardar", { exact: true })).toBeVisible();
  await shot(page, "12-sin-red");
  await type(page, " y sigo");
  await expect(page.getByText("No se pudo guardar", { exact: true })).toBeVisible();
  await context.setOffline(false);
  const retry = page.getByRole("button", { name: "Reintentar" });
  if (await retry.isVisible()) await retry.click().catch(() => undefined);
  await expect(said(page)).toHaveText("Guardado");
  expect(await wordsOf(id)).toBe("uno de la primera sin red y sigo");
});

test("the hardest pages fit, and nothing pasted is dangerous", async ({ page }, info) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  await join(page, `notes3-${info.project.name}-${Date.now()}@example.com`);
  const { id: area } = await makeArea(page, "Recomendacionesdeamigosquenoquieroolvidarnuncajamas", "heart");
  const long = `https://curso.example/${"una-direccion-larguisima-".repeat(8)}fin`;
  const name = "Apuntes completos de la clase sobre enrutamiento ".repeat(5).slice(0, 200);
  let parent: string | null = null;
  for (let level = 1; level < 20; level++) {
    parent = (await write(page, { title: `${level}. ${name}`.slice(0, 200), parent_id: parent, area_id: area })).id;
  }
  const head = Array.from({ length: 10 }, (_, at) => `Columna ${at + 1}`);
  const { id } = await write(page, {
    title: name, parent_id: parent, pinned: true,
    content: doc(
      p(long), p(t(long, { type: "link", attrs: { href: long } })), p(t("x".repeat(300), { type: "code" })),
      { type: "table", content: [row("tableHeader", head), row("tableCell", head.map(() => "supercalifragilistico"))] },
      list("taskList", box("palabra ".repeat(40)), box("Otra", true)),
      { type: "codeBlock", content: [t("y".repeat(300))] },
    ),
  });
  // As many as one member can have.
  const names = Array.from({ length: 1_980 }, (_, at) => at);
  const next = async (): Promise<void> => {
    const at = names.pop();
    if (at === undefined) return;
    const data = { id: crypto.randomUUID(), title: `Nota ${at}`, area_id: at % 2 ? area : null };
    expect((await page.request.post("/api/proxy/me/hub/notes", { data })).status()).toBe(201);
    return next();
  };
  await Promise.all(Array.from({ length: 8 }, next));
  expect(await notes(page)).toHaveLength(2_000);

  await goTo(page, `?nota=${id}`);
  await expect(text(page)).toContainText("palabra");
  await expectSound(page, WIDTHS);
  await shot(page, "13-dificil");
  if (onPhone(page)) {
    await goTo(page);
    await expect(page.getByRole("button", { name: /^Ver \d+ más/ }).first()).toBeVisible();
    await expectSound(page, WIDTHS);
    await goTo(page, `?nota=${id}`);
  }

  await expect(text(page)).toContainText("palabra");
  await text(page).getByRole("paragraph").filter({ hasText: "Otra" }).click();
  await text(page).evaluate((target) => {
    const data = new DataTransfer();
    data.setData("text/html", '<p>Pegado<img src=x onerror="window.bad=1"><script>window.bad=1</script> <a href="javascript:window.bad=1">enlace</a></p>');
    data.setData("text/plain", "Pegado enlace");
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText(/Las imágenes y los archivos no se pueden/)).toBeVisible();
  await expect(said(page)).toHaveText("Guardado");
  const kept = JSON.stringify((await note(page, id)).content);
  expect(kept).toContain("Pegado");
  expect(kept).not.toMatch(/javascript:|<script|onerror/);
  expect(await page.evaluate(() => "bad" in window)).toBe(false);
});
