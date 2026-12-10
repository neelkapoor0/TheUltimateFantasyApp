import { mkdirSync } from "node:fs";
import { test } from "@playwright/test";
import { expectHealthy, fixture, stateFile, watchErrors } from "./support";

/**
 * Phone screenshots of every main screen, for visual review (not assertions
 * beyond "no errors"). Run alone with: pnpm test:e2e screens
 */
const OUT = ".diag/shots";
mkdirSync(OUT, { recursive: true });

test.describe("screens", () => {
  test("public pages", async ({ page }) => {
    for (const [name, path] of [["landing", "/"], ["login", "/login"], ["signup", "/signup"]] as const) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
    }
  });

  test.use({ storageState: stateFile("alex") });
  test("signed-in pages", async ({ page }) => {
    const fx = fixture();
    const L = `/leagues/${fx.league.leagueId}`;
    const errors = watchErrors(page);
    const pages: Array<[string, string]> = [
      ["home", "/home"],
      ["leagues", "/leagues"],
      ["league-home", L],
      ["lineup", `${L}/lineup`],
      ["matchup", `${L}/matchup`],
      ["matchup-final", `${L}/matchup?week=3`],
      ["scoreboard", `${L}/scoreboard`],
      ["standings", `${L}/standings`],
      ["stats", `${L}/stats`],
      ["picks", `${L}/picks`],
      ["team", `${L}/teams/${fx.league.teamIds[1]}`],
      ["league-players", `${L}/players`],
      ["league-players-rostered", `${L}/players?status=rostered`],
      ["trades", `${L}/trades`],
      ["trade-pick-team", `${L}/trades/new`],
      ["trade-builder", `${L}/trades/new?with=${fx.league.teamIds[1]}`],
      ["players", "/players"],
      ["players-points", "/players?sort=points"],
      ["players-draft-league", `/leagues/${fx.draftLeague.leagueId}`],
      ["draft-lobby", `/leagues/${fx.draftLeague.leagueId}/draft`],
      ["profile", "/profile"],
    ];
    for (const [name, path] of pages) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expectHealthy(page);
      await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
    }
    // The shareable images render as PNGs.
    for (const kind of ["aura", "awards"]) {
      const img = await page.request.get(`/api/share/${fx.league.leagueId}/${kind}`);
      if (img.status() !== 200 || !img.headers()["content-type"]?.includes("image/png")) {
        throw new Error(`${kind} share image: ${img.status()} ${img.headers()["content-type"]}`);
      }
    }
    // A real player card: the top scorer on the points sort.
    await page.goto("/players?sort=points");
    await page.locator('a[href^="/players/"]').first().click();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/player-card.png`, fullPage: true });
    console.log(errors.length ? `errors:\n${errors.join("\n")}` : "no console errors");
  });
});
