import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const PASSWORD = "correct-horse-battery";
const EXERCISES = [
  "Barbell_Bench_Press_-_Medium_Grip", "Barbell_Squat", "Wide-Grip_Lat_Pulldown",
  "Standing_Calf_Raises", "Barbell_Hip_Thrust",
];

async function join(page: Page, email: string) {
  await page.goto("/registro", { waitUntil: "networkidle" });
  // Until the page wakes up it forgets what is typed.
  await expect(async () => {
    await page.getByLabel("Correo").fill(email);
    await page.getByLabel("Nombre").fill("Prueba");
    await page.getByLabel("Contraseña").fill(PASSWORD);
    await expect(page.getByText("Contraseña segura")).toBeVisible({ timeout: 1000 });
    await expect(page.getByLabel("Correo")).toHaveValue(email, { timeout: 100 });
  }).toPass();
  await page.getByRole("button", { name: "Registrarme" }).click();
  await page.getByLabel("Nombre del hogar").fill("Hogar de prueba");
  await page.getByRole("button", { name: "Crear" }).click();
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

/** At every width, in both themes; then back to the size it had. */
async function expectSound(page: Page) {
  const size = page.viewportSize()!;
  for (const width of [360, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [content, room] = await page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.clientWidth,
    ]);
    expect(content, `horizontal overflow at ${width}px on ${page.url()}`).toBeLessThanOrEqual(room);
  }
  await page.setViewportSize(size);
  await page.mouse.move(0, 0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await page.waitForTimeout(400);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => [v.id, v.nodes.map((n) => n.html)]), theme).toEqual([]);
  }
}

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
  await page.goto("/personal/finanzas", { waitUntil: "networkidle" });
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
  await press.getByLabel("Repeticiones, mínimo").fill("8");
  await press.getByLabel("Repeticiones, máximo").fill("12");
  await press.getByLabel("RIR, mínimo").fill("1");
  await press.getByLabel("RIR, máximo").fill("2");
  await press.getByLabel("Al fallo").fill("1");
  await press.getByLabel("Descanso (seg)").fill("120");
  await press.getByLabel("Peso (lb)").fill("17,5");
  await press.getByLabel("Nota").fill("Pies firmes en el piso");
  await page.getByRole("button", { name: "Subir Plancha abdominal" }).click();
  await expect(page.getByRole("button", { name: "Subir Plancha abdominal" })).toBeFocused();
  await expectSound(page);
  const order = await lines.locator("button[aria-expanded] > span > span:first-child").allTextContents();

  // Nothing typed is lost when the save fails.
  await page.route("**/me/hub/gym/routines/*", (route) => route.abort());
  await page.getByRole("button", { name: "Guardar rutina" }).click();
  await expect(page.getByText(/Revisa tu conexión/)).toBeVisible();
  await expect(press.getByLabel("Peso (lb)")).toHaveValue("17,5");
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
  await expect(press).toContainText("3 × 8–12 · RIR 1–2 · 1 al fallo · 17,5 lb");
  await press.getByRole("button", { name: /^Press/ }).click();
  await expect(press.getByLabel("Nota")).toHaveValue("Pies firmes en el piso");
  await expect(press.getByLabel("Descanso (seg)")).toHaveValue("120");

  await page.getByRole("button", { name: "Volver" }).click();
  const kept = page.waitForResponse((r) => r.url().endsWith("/gym/settings") && r.request().method() === "PUT");
  await page.getByRole("radio", { name: "kg" }).click();
  expect((await kept).ok()).toBe(true);
  await page.reload({ waitUntil: "networkidle" });
  await week.getByRole("link", { name: /Lunes/ }).click();
  await expect(press).toContainText("7,94 kg");

  await page.goto("/personal/gym/ejercicios", { waitUntil: "networkidle" });
  await expect(page.getByRole("list", { name: "Ejercicios" }).getByRole("listitem")).toHaveCount(40);
  await page.getByRole("button", { name: "Filtros" }).click();
  await page.getByLabel("Músculo").selectOption({ label: "Glúteos" });
  await expect(page.getByRole("list", { name: "Ejercicios" })).toContainText("Hip thrust con barra");
  await expectSound(page);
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
