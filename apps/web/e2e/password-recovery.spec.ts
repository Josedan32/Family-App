import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipWelcome } from "./helpers";

/**
 * Needs an API in development with the three email variables set (any value,
 * WEB_BASE_URL on localhost) and its console written to E2E_API_LOG: that is
 * where the fake sender leaves the links.
 */
const API_LOG = process.env.E2E_API_LOG;
test.skip(!API_LOG, "E2E_API_LOG is not set");

const OLD = "correct-horse-battery";
const NEW = "another-long-password";
const SENT = /Si ese correo tiene una cuenta, te enviamos un enlace/;

let accounts = 0;
const newEmail = () => `recovery${Date.now()}-${accounts++}@example.com`;

function links(): string[] {
  return readFileSync(API_LOG!, "utf8").match(/http\S+\/restablecer#token=[\w-]+/g) ?? [];
}

async function register(page: Page, email: string) {
  await page.goto("/registro", { waitUntil: "networkidle" });
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Nombre").fill("Persona");
  await page.getByLabel("Contraseña").fill(OLD);
  await page.getByRole("button", { name: "Registrarme" }).click();
  await expect(page.getByLabel("Nombre del hogar")).toBeVisible();
}

async function askForLink(page: Page, email: string): Promise<string> {
  const before = links().length;
  await page.goto("/recuperar", { waitUntil: "networkidle" });
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  await expect.poll(() => links().length).toBe(before + 1);
  return links()[before];
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
}

async function setPassword(page: Page, password: string) {
  await page.getByLabel("Contraseña nueva", { exact: true }).fill(password);
  await page.getByLabel("Confirmar contraseña nueva").fill(password);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
}

test("ask for a link, use it, and sign in with the new password only", async ({
  page,
  context,
}) => {
  const email = newEmail();
  await register(page, email);

  await page.goto("/login");
  await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();
  const link = await askForLink(page, email);
  const token = link.split("#token=")[1];

  // Everything the browser sends from here on, to any host.
  const leaks: string[] = [];
  context.on("request", (request) => {
    const sent = request.url() + JSON.stringify(request.headers());
    if (request.method() !== "POST" && sent.includes(token)) leaks.push(request.url());
    if (request.method() === "POST" && request.url().includes(token)) leaks.push(request.url());
  });

  await page.goto("about:blank");
  await page.goto(link, { waitUntil: "networkidle" });
  expect(await page.evaluate(() => window.location.href)).not.toContain(token);
  await setPassword(page, NEW);

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText("Contraseña actualizada")).toBeVisible();
  // This browser was signed in; the change closed that session.
  const names = (await context.cookies()).map((cookie) => cookie.name);
  expect(names.filter((name) => name.startsWith("fh_"))).toEqual([]);

  await signIn(page, email, OLD);
  await expect(page.getByRole("alert").first()).toContainText("Correo o contraseña incorrectos");
  await signIn(page, email, NEW);
  await expect(page.getByLabel("Nombre del hogar")).toBeVisible();

  await page.goto("about:blank");
  await page.goto(link, { waitUntil: "networkidle" });
  await setPassword(page, "a-third-long-password");
  await expect(page.getByRole("heading", { name: "Este enlace ya no sirve" })).toBeVisible();
  await page.getByRole("link", { name: "Pedir otro enlace" }).click();
  await expect(page).toHaveURL(/\/recuperar$/);

  expect(leaks).toEqual([]);
});

test("both screens open with an expired session", async ({ page, context, baseURL }) => {
  const payload = Buffer.from(JSON.stringify({ sub: "u", exp: 1 })).toString("base64url");
  await context.addCookies([
    { name: "fh_access", value: `h.${payload}.s`, url: baseURL! },
    { name: "fh_refresh", value: "expired", url: baseURL! },
  ]);
  await page.goto("/recuperar");
  await expect(page.getByRole("heading", { name: "Recuperar contraseña" })).toBeVisible();
  await page.goto("/restablecer#token=any");
  await expect(page.getByLabel("Contraseña nueva", { exact: true })).toBeVisible();
  // The same visit to a page that does need a session ends at login.
  await page.goto("/ajustes/perfil");
  await expect(page).toHaveURL(/\/login$/);
});

test("every state is accessible in both themes and never scrolls sideways", async ({ page }) => {
  test.setTimeout(90_000);
  const states: [string, () => Promise<unknown>][] = [
    ["login", () => page.goto("/login", { waitUntil: "networkidle" })],
    ["ask", () => page.goto("/recuperar", { waitUntil: "networkidle" })],
    [
      "sent",
      async () => {
        await page.getByLabel("Correo").fill("nobody@example.com");
        await page.getByRole("button", { name: "Enviar enlace" }).click();
        await expect(page.getByText(SENT)).toBeVisible();
      },
    ],
    [
      "new password",
      async () => {
        await page.goto("/restablecer#token=any", { waitUntil: "networkidle" });
        await page.getByLabel("Contraseña nueva", { exact: true }).fill("short");
        await page.getByLabel("Confirmar contraseña nueva").fill("other");
        const show = page.getByRole("button", { name: "Mostrar: Contraseña nueva" });
        const box = (await show.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        await show.click();
        await expect(page.getByLabel("Contraseña nueva", { exact: true })).toHaveAttribute(
          "type",
          "text",
        );
      },
    ],
    [
      "dead link",
      async () => {
        await page.getByLabel("Contraseña nueva", { exact: true }).fill(NEW);
        await page.getByLabel("Confirmar contraseña nueva").fill(NEW);
        await page.getByRole("button", { name: "Guardar contraseña" }).click();
        await expect(page.getByRole("link", { name: "Pedir otro enlace" })).toBeVisible();
      },
    ],
  ];

  for (const [name, reach] of states) {
    await reach();
    for (const [width, height] of [[360, 740], [430, 932], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${name} at ${width}px`).toBe(0);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        // Colours cross-fade; measure them once they have settled.
        await page.waitForTimeout(400);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations, `${name}, ${theme}, ${width}px`).toEqual([]);
        if (process.env.E2E_SHOTS) {
          const file = `${name}-${theme}-${width}.png`.replaceAll(" ", "-");
          await page.screenshot({ path: `${process.env.E2E_SHOTS}/${file}` });
        }
      }
    }
  }
});

test("the profile shows the account's email", async ({ page }) => {
  const email = `${"a-very-long-address-".repeat(2)}${Date.now()}@example.com`;
  await register(page, email);
  await page.getByLabel("Nombre del hogar").fill("Familia E2E");
  await page.getByRole("button", { name: "Crear" }).click();
  await skipWelcome(page);
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();

  // A tab of its own: the first one may still be refreshing, which cancels a goto.
  const profile = await page.context().newPage();
  await profile.setViewportSize({ width: 360, height: 740 });
  await profile.goto("/ajustes/perfil", { waitUntil: "networkidle" });
  await expect(profile.getByText(email)).toBeVisible();
  const overflow = await profile.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  if (process.env.E2E_SHOTS) await profile.screenshot({ path: `${process.env.E2E_SHOTS}/profile.png` });
});
