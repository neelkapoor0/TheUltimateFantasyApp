import { mkdirSync } from "node:fs";
import { chromium, type FullConfig } from "@playwright/test";
import { AUTH_DIR, FIXTURE, fixture, runScript, stateFile, type Fixture } from "./support";

export default async function globalSetup(config: FullConfig) {
  mkdirSync(AUTH_DIR, { recursive: true });
  runScript("scripts/e2e-setup.ts", ["setup", FIXTURE]);
  const fx = fixture();

  const baseURL = config.projects[0].use.baseURL!;
  const browser = await chromium.launch();
  for (const key of Object.keys(fx.users) as Array<keyof Fixture["users"]>) {
    const user = fx.users[key];
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(user.email);
    await page.getByLabel(/password/i).fill(user.password);
    await page.getByRole("button", { name: /log in|sign in/i }).click();
    await page.waitForURL(/\/home/, { timeout: 120_000 });
    await context.storageState({ path: stateFile(key) });
    await context.close();
  }
  await browser.close();
}
