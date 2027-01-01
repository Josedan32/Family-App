import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { expectSound, join } from "./helpers";

test("downloads your own data as an Excel file", async ({ page }, info) => {
  await join(page, `export-${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/ajustes/perfil", { waitUntil: "networkidle" });

  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Descargar mis datos/ }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  // An .xlsx is a zip: read as text on the way, it would not open.
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
  expect(bytes.subarray(-22, -18).toString("latin1")).toBe("PK\x05\x06");

  await expect(page.getByText("Tu archivo está listo")).toBeVisible();
  await expectSound(page);
});
