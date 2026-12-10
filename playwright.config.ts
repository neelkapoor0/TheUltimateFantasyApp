import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a real Supabase project (the one in .env.local),
 * through a local dev server. Test users are e2e-*@example.test and are
 * deleted afterwards. Run: pnpm test:e2e
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    ...devices["iPhone 13"],
    // Chromium with a phone viewport and touch (WebKit isn't required).
    browserName: "chromium",
    defaultBrowserType: undefined,
    baseURL: `http://localhost:${PORT}`,
    colorScheme: "dark",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `pnpm exec next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
