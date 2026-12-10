/**
 * Captures phone-sized screenshots for the README.
 *   pnpm build && pnpm start   (in another terminal)
 *   pnpm screenshots           (BASE_URL defaults to http://localhost:3000)
 */
import { chromium, devices } from "@playwright/test";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = "docs/screenshots";

const pages: Array<{ name: string; path: string }> = [
  { name: "landing", path: "/" },
  { name: "signup", path: "/signup" },
  { name: "login", path: "/login" },
];

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices["iPhone 13"], colorScheme: "dark" });
  const page = await context.newPage();
  for (const { name, path } of pages) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log(`saved ${OUT}/${name}.png`);
  }
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
