import { expect, test, type Page } from "@playwright/test";

import { expectSound, join } from "./helpers";

const GYM = "/api/proxy/me/hub/gym";
const BENCH = "Barbell_Bench_Press_-_Medium_Grip";
const PRESS = "Press de banca con barra";
const LB = 453.59237;
const DAY = 86_400_000;

const set = (pounds: number, reps: number, kind = "working", done = true) => ({
  kind, weight_g: Math.round(pounds * LB), reps, seconds: null, rir: null, done,
});

async function trained(page: Page, daysAgo: number, exercises: { exercise_key: string; sets: object[] }[]) {
  const start = Date.now() - daysAgo * DAY - 60 * 60_000;
  const saved = await page.request.put(`${GYM}/sessions/${crypto.randomUUID()}`, {
    data: {
      revision: 0, routine_id: null, name: "Empuje", notes: null, exercises,
      started_at: new Date(start).toISOString(), finished_at: new Date(start + 45 * 60_000).toISOString(),
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
}

/** Three weeks of invented data. What each figure must be is worked out by hand below. */
async function threeTrainings(page: Page) {
  await trained(page, 21, [
    // The warm-up is the heaviest of all, and counts for nothing.
    { exercise_key: BENCH, sets: [set(200, 1, "warmup"), set(90, 8), set(90, 8)] },
  ]);
  await trained(page, 7, [{ exercise_key: BENCH, sets: [set(95, 15)] }]);
  await trained(page, 0, [
    { exercise_key: BENCH, sets: [set(115, 6), set(115, 5), set(90, 9), set(90, 7, "drop"), set(300, 1, "working", false)] },
    { exercise_key: "Barbell_Squat", sets: [set(135, 5)] },
  ]);
}

test.use({ actionTimeout: 10_000, serviceWorkers: "block" });

test("each figure of the progress is the one worked out by hand", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `progreso-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Progreso", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Progreso", level: 1 })).toBeVisible();
  await expect(page.getByText(/La primera vez de un ejercicio no cuenta/)).toBeVisible();
  await expectSound(page);

  await threeTrainings(page);
  await page.reload({ waitUntil: "networkidle" });
  const bars = page.getByRole("region", { name: "Entrenamientos por semana" });
  await expect(bars.getByTestId("week-figure")).toContainText("1 entrenamiento");
  await expect(bars.getByRole("button", { name: /:/ })).toHaveCount(12);
  const counts = await bars.getByRole("button", { name: /:/ }).evaluateAll((all) =>
    all.map((one) => one.getAttribute("aria-label")!.split(": ")[1].split(" ")[0]));
  expect(counts).toEqual(["0", "0", "0", "0", "0", "0", "0", "0", "1", "0", "1", "1"]);

  // Bench: 3 working sets. Chest 3 × 1; shoulders and triceps 3 × 0,5. Squat: 1 × 1 and helpers 0,5.
  const muscles = page.getByRole("list", { name: "Músculos" });
  await expect(muscles.getByRole("link", { name: "Pecho 3 series" })).toBeVisible();
  await expect(muscles.getByRole("link", { name: "Hombros 1,5 series" })).toBeVisible();
  await expect(muscles.getByRole("link", { name: "Tríceps 1,5 series" })).toBeVisible();
  await expect(muscles.getByRole("link", { name: "Cuádriceps 1 serie" })).toBeVisible();
  await page.getByText(/^Sin trabajar/).click();
  const untrained = page.getByRole("list", { name: "Sin trabajar" });
  await expect(untrained.getByRole("link", { name: "Cuello" })).toBeVisible();

  // Today 115 × 6 beats 95 as a weight, although with fewer reps than 90 × 8.
  // 115 × (1 + 6 / 30) = 138, over 90 × (1 + 8 / 30) = 114. And 9 reps with 90, over 8.
  const records = page.getByRole("region", { name: "Récords" }).getByRole("listitem");
  await expect(records).toHaveCount(2);
  await expect(records.nth(0)).toContainText("Peso más alto115 lb × 6");
  await expect(records.nth(0)).toContainText("1RM estimado138 lb");
  await expect(records.nth(0)).toContainText("Más reps con el mismo peso90 lb × 9");
  // 95 × 15 is a record of weight, and of nothing else: no estimate over 12 reps.
  await expect(records.nth(1)).toContainText("Peso más alto95 lb × 15");
  await expect(records.nth(1)).not.toContainText("1RM");
  await expect(page.getByRole("main")).not.toContainText("200 lb");
  await expectSound(page);

  await bars.getByRole("button", { name: /:/ }).nth(8).click();
  await expect(muscles.getByRole("link", { name: "Pecho 2 series" })).toBeVisible();
  await expect(untrained.getByRole("link", { name: "Cuádriceps" })).toBeAttached();

  // The unit changes what is shown, not what is a record.
  expect((await page.request.put(`${GYM}/settings`, { data: { weight_unit: "kg" } })).ok()).toBe(true);
  await page.reload({ waitUntil: "networkidle" });
  await expect(records).toHaveCount(2);
  await expect(records.nth(0)).toContainText("Peso más alto52,16 kg × 6");
  await expect(records.nth(0)).toContainText("1RM estimado62,6 kg");
  await expect(records.nth(1)).toContainText("43,09 kg × 15");
});

test("the page of an exercise tells how it is done and how it is going", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `ficha-${info.project.name}-${Date.now()}@example.com`);
  await threeTrainings(page);
  await page.goto("/personal/gym/progreso", { waitUntil: "networkidle" });
  await page.getByRole("region", { name: "Récords" }).getByRole("link", { name: PRESS }).first().click();
  await expect(page.getByRole("heading", { name: PRESS, level: 1 })).toBeVisible();
  const details = page.getByRole("region", { name: "Cómo se hace" });
  await expect(details.getByRole("img")).toHaveCount(2);
  await expect(async () => {
    const widths = await details.getByRole("img").evaluateAll((all) =>
      all.map((img) => (img as HTMLImageElement).naturalWidth));
    expect(widths.every(Boolean)).toBe(true);
  }).toPass();
  await expect(details.getByRole("heading", { name: "Instrucciones" })).toBeVisible();

  const chart = page.getByRole("region", { name: "Tu progreso" });
  await expect(chart.getByTestId("point-figure")).toContainText("138 lb");
  // The one of 15 reps has no estimate: two points out of three trainings.
  await expect(chart.getByRole("row")).toHaveCount(3);
  await chart.getByRole("radio", { name: "Peso" }).click();
  await expect(chart.getByTestId("point-figure")).toContainText("115 lb");
  await expect(chart.getByRole("row")).toHaveText([/Fecha/, /90 lb/, /95 lb/, /115 lb/]);
  const plot = (await chart.getByTestId("plot").boundingBox())!;
  await page.mouse.move(plot.x + 12, plot.y + plot.height / 2);
  await expect(chart.getByTestId("point-figure")).toContainText("90 lb");

  await expect(page.getByRole("region", { name: "Últimas series" }).getByRole("link")).toHaveText([
    /115 × 6 · 115 × 5 · 90 × 9$/, /95 × 15$/, /90 × 8 · 90 × 8$/,
  ]);
  const records = page.getByRole("region", { name: "Récords" });
  await expect(records).toContainText("115 lb × 6");
  await expect(records).not.toContainText("200");
  await expectSound(page);

  // One time only, without a drawing: a message, no holes and nothing in English.
  await page.goto("/personal/gym/ejercicios/Barbell_Squat", { waitUntil: "networkidle" });
  await expect(chart).toContainText("Un entrenamiento más y verás aquí tu progreso.");
  await page.goto("/personal/gym/ejercicios/Zottman_Curl", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(chart).toContainText("Entrénalo dos veces");
  await expect(page.getByRole("heading", { name: "Instrucciones" })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(/zottman curl|dumbbell/i);
  await expectSound(page);
});

test("the body filters the catalog, and coming back finds it as it was", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `cuerpo-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/personal/gym/progreso", { waitUntil: "networkidle" });
  await page.locator('[data-muscle="chest"]').locator("path").first().click();
  await expect(page).toHaveURL(/ejercicios\?musculo=chest$/);
  const muscle = page.getByLabel("Músculo");
  await expect(muscle).toHaveValue("chest");
  await page.getByRole("button", { name: "Elegir en el cuerpo" }).click();
  await page.locator('[data-muscle="glutes"]').locator("path").first().click();
  await expect(muscle).toHaveValue("glutes");
  await expect(page.getByRole("listitem").filter({ hasText: "Glúteos" }).first()).toBeVisible();
  await expectSound(page);

  await page.getByRole("button", { name: /^Ver cómo se hace/ }).first().click();
  await page.getByRole("link", { name: "Ver ficha y progreso" }).click();
  await expect(page).toHaveURL(/ejercicios\/[^?]+$/);
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(muscle).toHaveValue("glutes");
});

test("looking at an exercise loses nothing of the routine or the training", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `notas-${info.project.name}-${Date.now()}@example.com`);
  const id = crypto.randomUUID();
  const saved = await page.request.put(`${GYM}/routines/${id}`, {
    data: {
      name: "Empuje", weekday: (new Date().getDay() + 6) % 7,
      exercises: [{ exercise_key: BENCH, rest_seconds: 90, sets: 3 }],
    },
  });
  expect(saved.ok()).toBe(true);
  const toPage = page.getByRole("link", { name: "Ver ficha y progreso" });
  const look = () => page.getByRole("button", { name: `Ver cómo se hace ${PRESS}` }).click();

  await page.goto(`/personal/gym/rutinas/${id}`, { waitUntil: "networkidle" });
  await page.getByLabel("Nombre").fill("Empuje pesado");
  await look();
  await toPage.click();
  // The question opens over the preview, where it can be answered.
  const question = page.getByRole("dialog", { name: "Cambios sin guardar" });
  await question.getByRole("button", { name: "Seguir editando" }).click();
  await expect(question).toHaveCount(0);
  await page.getByRole("dialog", { name: PRESS }).getByRole("button", { name: "Cerrar" }).click();
  await expect(page.getByLabel("Nombre")).toHaveValue("Empuje pesado");
  await page.getByRole("button", { name: "Guardar rutina" }).click();
  await expect(page).toHaveURL(/\/personal\/gym$/);

  await page.getByRole("button", { name: "Empezar", exact: true }).click();
  const training = page.getByRole("listitem", { name: PRESS });
  await training.getByLabel("Peso (lb), serie 1").fill("95");
  await training.getByLabel("Repeticiones, serie 1").fill("7");
  await training.getByRole("button", { name: "Serie 1 hecha" }).click();
  await look();
  await toPage.click();
  await expect(page.getByRole("heading", { name: PRESS, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(training.getByLabel("Peso (lb), serie 1")).toHaveValue("95");
  await expect(training.getByLabel("Repeticiones, serie 1")).toHaveValue("7");
  await expect(training.getByRole("button", { name: "Serie 1 hecha" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Pausar" })).toBeVisible();
});
