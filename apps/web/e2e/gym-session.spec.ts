import { expect, test, type Page } from "@playwright/test";

import { expectSound, join } from "./helpers";

const GYM = "/api/proxy/me/hub/gym";
const API = "**/me/hub/gym/**";
const BENCH = "Barbell_Bench_Press_-_Medium_Grip";
const PRESS = "Press de banca con barra";
const LB = 453.59237;

const plan = (low: number, high: number, pounds: number | null, more = {}) => ({
  kind: "working", target_min: low, target_max: high,
  weight_g: pounds && Math.round(pounds * LB), to_failure: false, ...more,
});

/** Without a day, so it is there whatever day this runs. */
async function plannedRoutine(page: Page) {
  const saved = await page.request.put(`${GYM}/routines/${crypto.randomUUID()}`, {
    data: {
      name: "Empuje", weekday: (new Date().getDay() + 6) % 7,
      exercises: [
        {
          exercise_key: BENCH, rir_min: 1, rir_max: 2, rest_seconds: 90,
          planned_sets: [
            plan(12, 15, 45, { kind: "warmup" }), plan(8, 10, 95), plan(6, 8, 115, { to_failure: true }),
          ],
        },
        { exercise_key: "Barbell_Squat", planned_sets: [plan(5, 5, 135), plan(5, 5, 155), plan(5, 5, 175)] },
      ],
    },
  });
  expect(saved.ok()).toBe(true);
}

/** Two hours ago: a warm-up and only one working set. */
async function trainedBefore(page: Page) {
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const set = { reps: 8, rir: null, seconds: null, done: true };
  const saved = await page.request.put(`${GYM}/sessions/${crypto.randomUUID()}`, {
    data: {
      revision: 0, routine_id: null, name: "Empuje", started_at: at(120), finished_at: at(70), notes: null,
      exercises: [{
        exercise_key: BENCH,
        sets: [
          { ...set, kind: "warmup", weight_g: Math.round(45 * LB), reps: 12 },
          { ...set, kind: "working", weight_g: Math.round(90 * LB) },
        ],
      }],
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
}

async function begin(page: Page) {
  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Empezar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Empuje", level: 1 })).toBeVisible();
}

const card = (page: Page, name = PRESS) => page.getByRole("listitem", { name });
const mark = (page: Page, set: number, name = PRESS) =>
  card(page, name).getByRole("button", { name: `Serie ${set} hecha` }).click();
const stored = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("fh:gym:")));

test.use({ actionTimeout: 10_000, serviceWorkers: "block" });

test("a member trains without a signal, closes the page and loses nothing", async ({ page, context }, info) => {
  test.setTimeout(180_000);
  await join(page, `entreno-${info.project.name}-${Date.now()}@example.com`);
  await plannedRoutine(page);
  await trainedBefore(page);
  await begin(page);

  // Each set against the same one of the last time, or against the plan.
  const rows = card(page).getByRole("row");
  await expect(rows.nth(1)).toContainText("45 × 12");
  await expect(rows.nth(2)).toContainText("90 × 8");
  await expect(rows.nth(3)).toContainText("—");
  await expect(rows.nth(3)).toContainText("6–8 al fallo");
  await expect(card(page).getByLabel("Peso (lb), serie 2")).toHaveValue("90");
  await expect(card(page).getByLabel("Peso (lb), serie 3")).toHaveValue("115");
  await card(page).getByLabel("Peso (lb), serie 2").fill("100");
  await expect(card(page).getByLabel("Peso (lb), serie 3")).toHaveValue("115");
  await expect(page.getByText("Guardado")).toBeVisible();
  await expectSound(page);

  await context.setOffline(true);
  for (const set of [1, 2, 3]) await mark(page, set);
  for (const set of [1, 2]) await mark(page, set, "Sentadilla con barra");
  await expect(page.getByText("Pendiente")).toBeVisible();
  const address = page.url();
  await page.close();

  // The page opens, and the API is still out of reach.
  await context.setOffline(false);
  await context.route(API, (route) => route.abort());
  const again = await context.newPage();
  await again.goto(address);
  await expect(again.getByRole("button", { name: /^Serie \d hecha$/, pressed: true })).toHaveCount(5);
  await expect(again.getByText("Pendiente")).toBeVisible();
  await context.unroute(API);
  await again.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(again.getByText("Guardado")).toBeVisible({ timeout: 20_000 });

  const active = await (await again.request.get(`${GYM}/sessions/active`)).json();
  type SavedSet = { done: boolean; weight_g: number };
  const sets = active.exercises.map((line: { sets: SavedSet[] }) => line.sets.map((one) => one.done));
  expect(sets).toEqual([[true, true, true], [true, true, false]]);
  expect(active.exercises[0].sets.map((one: SavedSet) => Math.round(one.weight_g / LB))).toEqual([45, 100, 115]);

  await again.getByRole("button", { name: "Terminar" }).click();
  await again.getByRole("button", { name: "Sí, terminar" }).click();
  await expect(again.getByText("5 de 6")).toBeVisible();
  // More weight is one, although with fewer repetitions than ever.
  await expect(again.getByRole("region", { name: "Récords" })).toContainText("115 lb × 6", { timeout: 20_000 });
  expect((await stored(again)).filter((key) => !key.endsWith(":unit"))).toEqual([]);
  await expectSound(again);

  await again.goto("/personal/gym/historial", { waitUntil: "networkidle" });
  await expect(again.getByRole("link", { name: /Empuje/ })).toHaveCount(2);
  await expectSound(again);
});

test("the timer follows the clock, can be handled and stays in sight", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `descanso-${info.project.name}-${Date.now()}@example.com`);
  await plannedRoutine(page);
  await page.clock.install();
  await begin(page);
  const timer = page.getByRole("timer");
  await expect(timer).toHaveText("1:30");
  await mark(page, 1);
  await expect(timer).toHaveText(/1:(30|2\d)/);
  await expectSound(page);

  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main button, main input")]
      .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.height < 44 || box.width < 44)
      .map(({ name, box }) => `${name}: ${box.width}×${box.height}`),
  );
  expect(small).toEqual([]);
  for (const end of [false, true]) {
    await page.evaluate((down) => window.scrollTo(0, down ? document.body.scrollHeight : 0), end);
    const bar = (await page.getByRole("button", { name: "Pausar" }).boundingBox())!;
    const nav = (await menu.boundingBox())!;
    const size = page.viewportSize()!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(size.height);
    // Below, above or beside it: on a desktop the menu is a column of its own.
    const clear = bar.y + bar.height <= nav.y || bar.y >= nav.y + nav.height || bar.x >= nav.x + nav.width;
    expect(clear, "the menu covers the timer").toBe(true);
  }

  await page.getByRole("button", { name: "Pausar" }).click();
  const paused = (await timer.textContent())!;
  await page.clock.fastForward("01:00");
  await expect(timer).toHaveText(paused);
  await page.getByRole("button", { name: /^Cambiar el descanso/ }).click();
  await expectSound(page);
  await page.getByRole("button", { name: "2:00", exact: true }).click();
  await expect(timer).toHaveText(/2:00|1:5\d/);
  // As when the phone sleeps: a minute goes by at once.
  await page.clock.fastForward("01:00");
  await expect(timer).toHaveText(/(1:00|0:5\d)/);
  await page.clock.fastForward("01:00");
  await expect(page.getByText("Descanso terminado")).toBeVisible();
  await expectSound(page);
});

test("a sleeping API stops nobody, and logging out leaves nothing", async ({ page }, info) => {
  test.setTimeout(120_000);
  await join(page, `dormida-${info.project.name}-${Date.now()}@example.com`);
  await plannedRoutine(page);
  await begin(page);
  await expect(page.getByText("Guardado")).toBeVisible();
  // It takes the request and never answers.
  await page.route(API, () => undefined);
  await mark(page, 1);
  await mark(page, 2);
  await expect(page.getByRole("button", { name: /^Serie \d hecha$/, pressed: true })).toHaveCount(2);
  await expect(page.getByText("Pendiente")).toBeVisible();
  expect(await stored(page)).not.toEqual([]);

  await page.goto("/ajustes/perfil", { waitUntil: "domcontentloaded" });
  const question = page.getByRole("dialog", { name: "Hay un entrenamiento sin enviar" });
  // The page may still be waking up at the first touch, and it never rests: the API holds it.
  await expect(async () => {
    await page.getByRole("button", { name: "Cerrar sesión" }).filter({ visible: true }).first().click();
    await expect(question).toBeVisible({ timeout: 9_000 });
  }).toPass();
  await question.getByRole("button", { name: "Cerrar sesión y perderlo" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await stored(page)).toEqual([]);
});

test("any routine can be started, and only one at a time", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `cualquiera-${info.project.name}-${Date.now()}@example.com`);
  const tomorrow = (new Date().getDay() + 7) % 7;
  for (const [name, weekday] of [["Espalda y bíceps", tomorrow], ["Extra", null]] as const) {
    const saved = await page.request.put(`${GYM}/routines/${crypto.randomUUID()}`, {
      data: { name, weekday, exercises: [{ exercise_key: BENCH, planned_sets: [plan(8, 10, 95)] }] },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
  }
  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await expectSound(page);
  await page.getByRole("button", { name: "Empezar Espalda y bíceps" }).click();
  await expect(page.getByRole("heading", { name: "Espalda y bíceps", level: 1 })).toBeVisible();
  await expect(page.getByText("Guardado")).toBeVisible();
  const active = await (await page.request.get(`${GYM}/sessions/active`)).json();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  expect(active).toMatchObject({ name: "Espalda y bíceps", performed_on: today });
  const routines = await (await page.request.get(`${GYM}/routines`)).json();
  expect(routines.map((one: { weekday: number | null }) => one.weekday).sort()).toEqual([tomorrow, null].sort());

  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: /^Empezar/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Continuar Espalda y bíceps" })).toHaveCount(2);
  await expectSound(page);
  const second = await page.request.put(`${GYM}/sessions/${crypto.randomUUID()}`, {
    data: {
      revision: 0, routine_id: null, name: "Otro", started_at: new Date().toISOString(),
      finished_at: null, notes: null, exercises: [],
    },
  });
  expect(second.status()).toBe(409);

  await page.getByRole("link", { name: /^Extra/ }).click();
  await page.getByRole("link", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Eliminar entrenamiento" }).click();
  await page.getByRole("button", { name: "Sí, eliminar" }).click();
  await page.getByRole("link", { name: /^Extra/ }).click();
  await page.getByLabel("Nombre").fill("Extra largo");
  await page.getByRole("button", { name: "Empezar", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Guarda antes de empezar" })).toBeVisible();
  await expectSound(page);
  await page.getByRole("button", { name: "Guardar y empezar" }).click();
  await expect(page.getByRole("heading", { name: "Extra largo", level: 1 })).toBeVisible();
});
