import { defineConfig, devices } from "@playwright/test";

// Overridable: 3000 may belong to another project on this machine.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  // Both projects share one dev-mode server and one Postgres database, with
  // no fixture isolation between tests — running them concurrently produces
  // real cross-test interference (a household join racing another test's
  // in-flight request), not just slowness.
  workers: 1,
  use: { baseURL },
  projects: [
    { name: "iphone", use: { ...devices["iPhone 13"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm run dev",
    url: baseURL,
    reuseExistingServer: true,
  },
});
