import { expect, test, type Locator } from "@playwright/test";

import { ROUTINE_CSV } from "../src/test/routineCsv";
import { expectSound, join } from "./helpers";

const EXERCISES = [
  "Barbell_Bench_Press_-_Medium_Grip", "Barbell_Squat", "Wide-Grip_Lat_Pulldown",
  "Standing_Calf_Raises", "Barbell_Hip_Thrust",
];

const choose = async (sheet: Locator, search: string, name: string) => {
  await sheet.getByRole("searchbox").fill(search);
  await sheet.getByRole("list").getByRole("button", { name }).first().click();
};

// Without the service worker, whose requests `page.route` cannot cut.
test.use({ actionTimeout: 10_000, serviceWorkers: "block" });

test("a member builds a routine from the catalog and finds it as they left it", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await join(page, `gym-${info.project.name}-${Date.now()}@example.com`);
  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  await menu.getByRole("link", { name: "Gym" }).click();
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await expect(menu.locator('[aria-current="page"]')).toHaveText("Gym");
  await expect(page.getByText("Aún no tienes rutinas.")).toBeVisible();
  await expectSound(page);

  await page.getByRole("button", { name: "Crear rutina" }).click();
  await page.getByLabel("Nombre").fill("Cuerpo completo");
  await page.getByLabel("Día").selectOption({ label: "Lunes" });
  await page.getByRole("button", { name: "Agregar ejercicios" }).click();
  const picker = page.getByRole("dialog", { name: "Agregar ejercicios" });
  await choose(picker, "press banca", "Press de banca con barra");
  await choose(picker, "jalon", "Jalón al pecho");
  await choose(picker, "gemelos", "Elevación de pantorrilla de pie en máquina");
  await choose(picker, "hip thrust", "Hip thrust con barra");
  await choose(picker, "squat", "Sentadilla con barra");
  await choose(picker, "curl mancuerna", "Curl de bíceps con mancuernas");
  await choose(picker, "plank", "Plancha abdominal");
  await picker.getByRole("searchbox").fill("");
  await expectSound(page);
  await picker.getByRole("button", { name: "Agregar 7 ejercicios" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const lines = page.getByRole("list", { name: "Ejercicios de la rutina" }).getByRole("listitem");
  await expect(lines).toHaveCount(7);
  const press = lines.filter({ hasText: "Press de banca" });
  await press.getByRole("button", { name: /^Press/ }).click();
  for (const [set, reps, weight] of [["1", "8,12", "17,5"], ["2", "8-12", "17,5"], ["3", "6-8", "20"]]) {
    await press.getByLabel(`Repeticiones, serie ${set}`).fill(reps);
    await press.getByLabel(`Peso (lb), serie ${set}`).fill(weight);
  }
  await expect(press.getByLabel("Repeticiones, serie 1")).toHaveValue("8-12");
  await press.getByLabel("RIR, mínimo").fill("1");
  await press.getByLabel("RIR, máximo").fill("2");
  await press.getByRole("button", { name: "Al fallo, serie 3" }).click();
  await press.getByLabel("Descanso (seg)").fill("120");
  await press.getByLabel("Nota").fill("Pies firmes en el piso");
  await page.getByRole("button", { name: "Subir Plancha abdominal" }).click();
  await expect(page.getByRole("button", { name: "Subir Plancha abdominal" })).toBeFocused();
  await expectSound(page);
  const order = await lines.locator("button[aria-expanded] > span > span:first-child").allTextContents();

  // Nothing typed is lost when the save fails.
  await page.route("**/me/hub/gym/routines/*", (route) => route.abort());
  await page.getByRole("button", { name: "Guardar rutina" }).click();
  await expect(page.getByText(/Revisa tu conexión/)).toBeVisible();
  await expect(press.getByLabel("Peso (lb), serie 3")).toHaveValue("20");
  await page.unroute("**/me/hub/gym/routines/*");
  await page.getByRole("button", { name: "Guardar rutina" }).click();
  await expect(page).toHaveURL(/\/personal\/gym$/);

  await page.reload({ waitUntil: "networkidle" });
  const week = page.getByRole("region", { name: "Tu semana" });
  await expect(week.getByRole("link", { name: /Lunes/ })).toContainText("7 ejercicios");
  await expectSound(page);
  await week.getByRole("link", { name: /Lunes/ }).click();
  await expect(page.getByLabel("Nombre")).toHaveValue("Cuerpo completo");
  expect(await lines.locator("button[aria-expanded] > span > span:first-child").allTextContents()).toEqual(order);
  await expect(press).toContainText("3 series · 6–12 reps · RIR 1–2 · 1 al fallo · 17,5–20 lb");
  await press.getByRole("button", { name: /^Press/ }).click();
  await expect(press.getByLabel("Nota")).toHaveValue("Pies firmes en el piso");
  await expect(press.getByLabel("Descanso (seg)")).toHaveValue("120");

  await page.getByRole("button", { name: "Volver" }).click();
  const kept = page.waitForResponse((r) => r.url().endsWith("/gym/settings") && r.request().method() === "PUT");
  await page.getByRole("radio", { name: "kg" }).click();
  expect((await kept).ok()).toBe(true);
  await page.reload({ waitUntil: "networkidle" });
  await week.getByRole("link", { name: /Lunes/ }).click();
  await expect(press).toContainText("7,94–9,07 kg");

  await page.goto("/personal/gym/ejercicios", { waitUntil: "networkidle" });
  await expect(page.getByRole("list", { name: "Ejercicios" }).getByRole("listitem")).toHaveCount(40);
  await page.getByLabel("Músculo").selectOption({ label: "Glúteos" });
  await expect(page.getByRole("list", { name: "Ejercicios" })).toContainText("Hip thrust con barra");
  await expectSound(page);
});

test("an exercise shows how it is done, in the list and in the routine", async ({ page, browserName }, info) => {
  test.setTimeout(120_000);
  await join(page, `dibujos-${info.project.name}-${Date.now()}@example.com`);
  const saved = await page.request.put(`/api/proxy/me/hub/gym/routines/${crypto.randomUUID()}`, {
    data: {
      name: "Con dibujos", weekday: null,
      // One of ours with a drawing, one of theirs, one without.
      exercises: ["Barbell_Squat", "repdb-kettlebell-squat", "Zottman_Curl"].map((key) => ({
        exercise_key: key, sets: 3,
      })),
    },
  });
  expect(saved.ok()).toBe(true);
  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: /Con dibujos/ }).click();
  const lines = page.getByRole("list", { name: "Ejercicios de la rutina" }).getByRole("listitem");
  const loaded = (images: Locator) =>
    expect(async () => {
      const widths = await images.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth));
      expect(widths.length).toBeGreaterThan(0);
      expect(widths.every(Boolean)).toBe(true);
    }).toPass();
  await expect(lines.locator("img")).toHaveCount(3);
  await loaded(lines.locator("img"));
  await expectSound(page);

  await page.getByRole("button", { name: "Agregar ejercicios" }).click();
  const picker = page.getByRole("dialog", { name: "Agregar ejercicios" });
  await picker.getByLabel("Músculo").selectOption({ label: "Pecho" });
  await picker.getByLabel("Equipo").selectOption({ label: "Kettlebell" });
  await expect(picker.getByRole("listitem").first()).toContainText("Pecho · Kettlebell");
  await loaded(picker.getByRole("listitem").locator("img"));

  // Holding the row opens the preview, and lifting the finger chooses nothing.
  const row = picker.getByRole("listitem").first().getByRole("button").first();
  const name = (await row.locator("span > span").first().textContent())!;
  const box = (await row.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const preview = page.getByRole("dialog", { name, exact: true });
  await expect(preview).toBeVisible();
  await page.mouse.up();
  await expect(preview.getByRole("img")).toHaveCount(2);
  await loaded(preview.getByRole("img"));
  await expect(preview.getByRole("heading", { name: "Instrucciones" })).toBeVisible();
  await expect(preview.getByRole("heading", { name: "Consejos" })).toBeVisible();
  await expectSound(page);
  await preview.getByRole("button", { name: "Cerrar" }).click();
  await expect(preview).toHaveCount(0);
  await expect(row).toHaveAttribute("aria-pressed", "false");

  // What keeps Safari's own menu and selection away. Only WebKit knows the first.
  const held = await row.evaluate((button) => {
    const style = getComputedStyle(button.parentElement!);
    return [
      style.getPropertyValue("-webkit-user-select"), style.getPropertyValue("-webkit-touch-callout"),
    ];
  });
  expect(held[0]).toBe("none");
  if (browserName === "webkit" && held[1]) expect(held[1]).toBe("none");

  await page.goto("/ajustes/visualizacion", { waitUntil: "networkidle" });
  await expect(page.getByRole("link", { name: "Exercise data by RepDB (repdb.co)" })).toHaveAttribute(
    "href", "https://repdb.co",
  );
});

test("today, the training and its swap show how an exercise is done", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `hoy-${info.project.name}-${Date.now()}@example.com`);
  const saved = await page.request.put(`/api/proxy/me/hub/gym/routines/${crypto.randomUUID()}`, {
    data: {
      name: "De hoy", weekday: (new Date().getDay() + 6) % 7,
      exercises: ["Barbell_Squat", "Zottman_Curl"].map((key) => ({ exercise_key: key, rest_seconds: 90, sets: 3 })),
    },
  });
  expect(saved.ok()).toBe(true);
  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  const today = page.getByRole("region", { name: /^Hoy/ });
  await expect(today.locator("img")).toHaveCount(2);
  await expectSound(page);
  const preview = page.getByRole("dialog", { name: "Sentadilla con barra" });
  const box = (await today.getByText("Sentadilla con barra").boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 5);
  await page.mouse.down();
  await expect(preview.getByRole("img")).toHaveCount(2);
  await page.mouse.up();
  await expectSound(page);
  await preview.getByRole("button", { name: "Cerrar" }).click();
  await expect(preview).toHaveCount(0);

  await page.getByRole("button", { name: "Empezar", exact: true }).click();
  const squat = page.getByRole("listitem", { name: "Sentadilla con barra" });
  await squat.getByRole("button", { name: "Serie 1 hecha" }).click();
  await expect(squat.locator("img")).toHaveCount(1);
  await expectSound(page);
  await squat.getByRole("button", { name: /^Ver cómo/ }).click();
  await expect(preview.getByRole("heading", { name: "Instrucciones" })).toBeVisible();
  await preview.getByRole("button", { name: "Cerrar" }).click();
  await expect(squat.getByRole("button", { name: "Serie 1 hecha" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Pausar" })).toBeVisible();

  await squat.getByRole("button", { name: "Opciones de Sentadilla con barra" }).click();
  await page.getByRole("button", { name: "Cambiar por otro" }).click();
  const swap = page.getByRole("dialog", { name: "Cambiar ejercicio" });
  const other = swap.getByRole("listitem").first();
  await expect(other.locator("img")).toHaveCount(1);
  await expectSound(page);
  const name = (await other.getByRole("button").first().locator("span > span").first().textContent())!;
  await other.getByRole("button", { name: /^Ver cómo/ }).click();
  await page.getByRole("dialog", { name, exact: true }).getByRole("button", { name: "Cerrar" }).click();
  await other.getByRole("button").first().click();
  await expect(page.getByRole("listitem", { name, exact: true })).toBeVisible();
});

test("a routine sent twice is one, even at the same time", async ({ page }, info) => {
  await join(page, `doble-${info.project.name}-${Date.now()}@example.com`);
  const id = crypto.randomUUID();
  const data = { name: "Doble", weekday: 0, exercises: EXERCISES.map((key) => ({ exercise_key: key, sets: 3 })) };
  const answers = await Promise.all(
    Array.from({ length: 4 }, () => page.request.put(`/api/proxy/me/hub/gym/routines/${id}`, { data })),
  );
  expect(answers.map((a) => a.status())).toEqual([200, 200, 200, 200]);
  const routines = await (await page.request.get("/api/proxy/me/hub/gym/routines")).json();
  expect(routines).toHaveLength(1);
  expect(routines[0].exercises).toHaveLength(EXERCISES.length);
});

test("a member imports a routine from a csv, after reviewing it", async ({ page }, info) => {
  test.setTimeout(150_000);
  await join(page, `csv-${info.project.name}-${Date.now()}@example.com`);
  const taken = await page.request.put(`/api/proxy/me/hub/gym/routines/${crypto.randomUUID()}`, {
    data: { name: "La de siempre", weekday: 0, exercises: [{ exercise_key: "Barbell_Squat", sets: 3 }] },
  });
  expect(taken.ok()).toBe(true);
  const changes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/me/hub/gym") && request.method() !== "GET") changes.push(request.method());
  });

  await page.goto("/personal/gym", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Importar" }).click();
  await expectSound(page);
  await page.getByLabel("Archivo CSV").setInputFiles({
    name: "rutina.csv", mimeType: "text/csv", buffer: Buffer.from(ROUTINE_CSV),
  });
  await expect(page.getByText("El lunes ya tiene «La de siempre». Esta quedará sin día.")).toBeVisible();
  const doubts = page.getByRole("region", { name: "Por revisar" });
  await expect(doubts.getByRole("listitem")).toHaveCount(1);
  const confirm = page.getByRole("button", { name: "Importar 2 rutinas" });
  await expect(confirm).toBeDisabled();
  await expectSound(page);

  await doubts.getByRole("button", { name: /^Crear/ }).click();
  const form = page.getByRole("dialog", { name: "Crear ejercicio" });
  await form.getByLabel("Músculo principal").selectOption({ label: "Espalda media" });
  await form.getByRole("button", { name: "Usar" }).click();
  await expect(doubts).toHaveCount(0);
  const monday = page.getByRole("region", { name: "Lunes" });
  await expect(monday).toContainText("3 × 8–12 · RIR 1–2 · 1 al fallo · 20 lb");
  await expect(monday).toContainText("Peso: 45lb x 2");
  await expectSound(page);
  expect(changes).toEqual([]);

  await confirm.click();
  await expect(page).toHaveURL(/\/personal\/gym$/);
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("region", { name: "Sin día" })).toContainText("Lunes3 ejercicios");
  await page.getByRole("region", { name: "Tu semana" }).getByRole("link", { name: /Jueves/ }).click();
  await expect(page.getByRole("list", { name: "Ejercicios de la rutina" })).toContainText(
    "3 × 30–45 seg · 2 al fallo",
  );
});

test("leaving a routine with unsaved changes asks first", async ({ page }, info) => {
  test.setTimeout(120_000);
  await join(page, `gym-leave-${info.project.name}-${Date.now()}@example.com`);
  const menu = page.getByRole("navigation", { name: "Módulos" }).filter({ visible: true });
  await menu.getByRole("link", { name: "Gym" }).click();
  await page.getByRole("button", { name: "Crear rutina" }).click();
  const name = page.getByLabel("Nombre");
  await name.fill("Piernas");
  // A panel in the address, opened and closed, does not confuse the way back.
  await page.getByRole("button", { name: "Agregar ejercicios" }).click();
  await choose(page.getByRole("dialog"), "hip thrust", "Hip thrust con barra");
  await page.getByRole("button", { name: "Agregar 1 ejercicio" }).click();
  await expect(page).not.toHaveURL(/ver=/);
  const editor = page.url();
  const question = page.getByRole("dialog", { name: "Cambios sin guardar" });

  const exits = [
    async () => {
      // A phone keeps the finance sections inside the circle.
      const circle = menu.getByRole("button", { name: "Finanzas" });
      if (!(await circle.isVisible())) return menu.getByRole("link", { name: "Ahorros" }).click();
      await circle.click();
      const finances = page.getByRole("dialog", { name: "Finanzas" });
      await finances.getByRole("link", { name: "Ahorros" }).click();
    },
    () => page.getByRole("button", { name: "Volver" }).click(),
    () => page.goBack({ waitUntil: "commit" }).then(() => undefined, () => undefined),
  ];
  for (const [index, leave] of exits.entries()) {
    await leave();
    await expect(question, `exit ${index}`).toBeVisible();
    if (index === 0) await expectSound(page);
    await question.getByRole("button", { name: "Seguir editando" }).click();
    await expect(question).toHaveCount(0);
    await expect(page).toHaveURL(editor);
    await expect(name).toHaveValue("Piernas");
    await expect(page.getByRole("list", { name: "Ejercicios de la rutina" })).toContainText("Hip thrust");
  }

  await page.getByRole("button", { name: "Volver" }).click();
  await question.getByRole("button", { name: "Salir sin guardar" }).click();
  await expect(page.getByText("Aún no tienes rutinas.")).toBeVisible();
  await expect(page).toHaveURL(/\/personal\/gym$/);

  await page.getByRole("button", { name: "Crear rutina" }).click();
  await name.fill("Piernas");
  await menu.getByRole("link", { name: "Ahorros" }).click();
  await question.getByRole("button", { name: "Salir sin guardar" }).click();
  await expect(page).toHaveURL(/tab=savings/);
});
