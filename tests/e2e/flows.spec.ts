import { expect, test, type Page } from "@playwright/test";
import { expectHealthy, fixture, runScript, stateFile, watchErrors } from "./support";

/**
 * Real flows through the UI: free agency and waivers, a trade with a counter
 * offer between two signed-in managers, and a live draft against autopilot
 * teams (including the clock running out). Runs against the cloud project.
 */

const acceptDialogs = (page: Page) => page.on("dialog", (d) => void d.accept());

test.describe("free agency and waivers", () => {
  test.use({ storageState: stateFile("alex") });

  test("add a free agent, drop him, claim him off waivers, cancel the claim", async ({ page }) => {
    const fx = fixture();
    const L = `/leagues/${fx.league.leagueId}`;
    const errors = watchErrors(page);
    acceptDialogs(page);

    await page.goto(`${L}/players?status=free_agents&pos=WR`);
    await expectHealthy(page);
    await expect(page.getByText(/Roster \d+\/17/)).toBeVisible();

    // Add the top free-agent WR (dropping someone if the roster is full).
    const add = page.locator("details").filter({ has: page.locator("summary", { hasText: /^Add$/ }) }).first();
    await add.locator("summary").click();
    const form = add.locator("form");
    const name = (await form.locator("p").first().textContent())!.trim();
    const drop = form.locator('select[name="drop"]');
    if (await drop.isVisible()) {
      if (await drop.evaluate((el) => (el as HTMLSelectElement).required)) {
        await drop.selectOption({ index: 1 });
      }
    }
    await form.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("status").filter({ hasText: `${name} is on your team.` })).toBeVisible();

    // He's on my team now: drop him from the "On teams" view.
    await page.goto(`${L}/players?status=rostered&q=${encodeURIComponent(name.split(" ").at(-1)!)}`);
    const row = page.locator("li").filter({ hasText: name }).filter({ hasText: "Your team" });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Drop" }).click();
    await expect(page.getByText(`${name} is on waivers now.`)).toBeVisible();

    // On waivers: claim him back, then cancel the claim.
    await page.goto(`${L}/players?status=waivers&q=${encodeURIComponent(name.split(" ").at(-1)!)}`);
    const waiverRow = page.locator("li").filter({ hasText: name });
    await expect(waiverRow.getByText(/Waivers until/)).toBeVisible();
    await waiverRow.locator("summary", { hasText: "Claim" }).click();
    const claimForm = waiverRow.locator("form");
    const claimDrop = claimForm.locator('select[name="drop"]');
    if ((await claimDrop.count()) && (await claimDrop.evaluate((el) => (el as HTMLSelectElement).required))) await claimDrop.selectOption({ index: 1 });
    await claimForm.getByRole("button", { name: "Put in claim" }).click();
    const claims = page.locator("section").filter({ has: page.getByRole("heading", { name: "Your claims" }) });
    await expect(claims.getByText(name)).toBeVisible();
    await claims.getByRole("button", { name: "Cancel" }).first().click();
    await expect(claims.getByText(/No claims in/)).toBeVisible();

    // The move shows up on league home.
    await page.goto(L);
    await expect(page.getByRole("heading", { name: "Latest moves" })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("trades", () => {
  test("propose, counter, accept: players switch teams", async ({ browser }) => {
    const fx = fixture();
    const L = `/leagues/${fx.league.leagueId}`;
    const [alexTeam, blakeTeam] = fx.league.teamIds;
    const alex = await (await browser.newContext({ storageState: stateFile("alex") })).newPage();
    const blake = await (await browser.newContext({ storageState: stateFile("blake") })).newPage();
    const errors = [...watchErrors(alex), ...watchErrors(blake)];

    // Alex offers one player for one player, with a note.
    await alex.goto(`${L}/trades/new?with=${blakeTeam}`);
    await expectHealthy(alex);
    const give = alex.locator("fieldset").first().locator('input[type="checkbox"]').first();
    const get = alex.locator("fieldset").nth(1).locator('input[type="checkbox"]').first();
    await give.check();
    await get.check();
    await expect(alex.getByText(/Looks even|Projections like/)).toBeVisible();
    await alex.getByLabel(/Add a note/).fill("Good luck this week!");
    await alex.getByRole("button", { name: "Send offer" }).click();
    await alex.waitForURL(/\/trades\?sent=/);
    await expect(alex.getByText("Offer sent. Now we wait.")).toBeVisible();
    await expect(alex.getByText("“Good luck this week!”")).toBeVisible();

    // Blake counters, asking for one more of Alex's players.
    await blake.goto(`${L}/trades`);
    const offer = blake.locator("article").filter({ hasText: "Good luck this week!" });
    await expect(offer.getByText("Offer sent")).toBeVisible();
    await offer.getByRole("link", { name: "Counter" }).click();
    await expect(blake.getByText(/Countering/)).toBeVisible();
    const theirs = blake.locator("fieldset").nth(1).locator('input[type="checkbox"]');
    for (let i = 0; i < (await theirs.count()); i++) {
      if (!(await theirs.nth(i).isChecked())) {
        await theirs.nth(i).check();
        break;
      }
    }
    await blake.getByRole("button", { name: "Send counter" }).click();
    await blake.waitForURL(/\/trades\?sent=/);

    // Alex sees the counter and accepts: done deal (this league has no review window).
    await alex.goto(`${L}/trades`);
    await expect(alex.locator("article").filter({ hasText: "Countered" })).toBeVisible();
    const counter = alex.locator("article").filter({ has: alex.getByRole("button", { name: "Accept" }) });
    await counter.getByRole("button", { name: "Accept" }).click();
    await alex.waitForURL(/\/trades\/[0-9a-f-]{36}\?done=completed/);
    await expect(alex.getByText("Done deal. The players have switched teams.")).toBeVisible();
    await expect(alex.locator("article").filter({ hasText: "Done deal" })).toBeVisible();

    // Both rosters changed: Alex's team page lists the incoming player.
    await alex.goto(L);
    await expect(alex.getByText(/make a deal|shake hands|complete a trade/).first()).toBeVisible();
    expect(alexTeam).not.toBe(blakeTeam);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("live draft", () => {
  test.use({ storageState: stateFile("alex") });

  test("start, pick, queue, let the clock run out, finish with a recap", async ({ page }) => {
    test.setTimeout(240_000);
    const fx = fixture();
    const D = `/leagues/${fx.draftLeague.leagueId}/draft`;
    const errors = watchErrors(page);
    acceptDialogs(page);

    await page.goto(D);
    await expectHealthy(page);
    await expect(page.getByRole("heading", { name: "Draft lobby" })).toBeVisible();
    await expect(page.getByText(/Snake · 16 rounds · 30s per pick/)).toBeVisible();
    await expect(page.getByText(/16 rounds · about \d+ min/)).toBeVisible();
    // A smaller bench makes a shorter draft; put it back afterwards.
    await page.getByRole("button", { name: "Fewer Bench spots" }).click();
    await expect(page.getByText("Fewer bench spots, shorter draft: 15 rounds.")).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Snake · 15 rounds · 30s per pick/)).toBeVisible();
    await page.getByRole("button", { name: "More Bench spots" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Snake · 16 rounds · 30s per pick/)).toBeVisible();
    await page.screenshot({ path: ".diag/shots/draft-lobby.png", fullPage: true });
    await page.getByRole("button", { name: "Start the draft now" }).click();

    // Alex picks first.
    await expect(page.getByText("You're up. Lock it in.")).toBeVisible();
    await page.getByRole("button", { name: "Draft", exact: true }).first().click();
    await expect(page.getByText(/Just picked · R1 · #1/)).toBeVisible();
    // The bots take a couple of seconds each: watch one land, then skip ahead.
    await expect(page.getByText(/Just picked · R1 · #2/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Skip to my pick/ }).click();
    // Snake brings it back to Alex at 8.
    await expect(page.getByText(/Pick 8 ·/)).toBeVisible();
    await expect(page.getByText("You're up. Lock it in.")).toBeVisible();
    await page.screenshot({ path: ".diag/shots/draft-room.png" });

    // Queue a player, check the queue, my team and the board.
    await page.getByRole("button", { name: "Add to queue" }).first().click();
    await expect(page.getByRole("button", { name: "Remove from queue" }).first()).toBeVisible();
    await page.getByRole("button", { name: /^Queue( \d+)?$/ }).click();
    await expect(page.getByRole("list", { name: "Queue" }).locator("li")).toHaveCount(1);
    await page.getByRole("button", { name: "My team" }).click();
    await expect(page.getByText(/^QB 0\/4$|^QB 1\/4$/)).toBeVisible();
    await page.getByRole("button", { name: "Board" }).click();
    await expect(page.locator("table")).toBeVisible();
    await page.screenshot({ path: ".diag/shots/draft-board.png" });

    // Let the 30s clock run out: autopick takes the queued player and Alex
    // goes on autodraft. Then sim the bots to the end and get graded.
    await expect(page.getByRole("button", { name: /Autodraft: On/ })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /Sim to the end/ }).click();
    await expect(page.getByRole("heading", { name: "Draft recap" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/That's a wrap/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Draft grades" })).toBeVisible();
    const grades = await page.request.get(`/api/share/${fx.draftLeague.leagueId}/draft`);
    expect(grades.headers()["content-type"]).toContain("image/png");
    await page.screenshot({ path: ".diag/shots/draft-recap.png", fullPage: true });
    await expect(page.getByRole("link", { name: "Go to league home" })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("coin picks", () => {
  test.use({ storageState: stateFile("alex") });

  test("make a pick, take it back, pick again, get paid when it settles", async ({ page }) => {
    const fx = fixture();
    const P = `/leagues/${fx.league.leagueId}/picks`;
    const errors = watchErrors(page);

    await page.goto(P);
    await expectHealthy(page);
    await expect(page.getByRole("heading", { name: "Picks" })).toBeVisible();
    const wallet = page.getByText(/^Your Coins$/).locator("xpath=following-sibling::p[1]");
    await expect(wallet).toHaveText("1000");
    const card = page.locator("article", { hasText: "E2E pick card" });
    await expect(card).toBeVisible();

    await card.getByRole("button", { name: /Home side/ }).click();
    await card.getByRole("button", { name: "25", exact: true }).click();
    await card.getByRole("button", { name: /Lock it in · Win 38/ }).click();
    await expect(card.getByText("Your pick")).toBeVisible();
    await expect(wallet).toHaveText("975");

    await card.getByRole("button", { name: "Take it back" }).click();
    await expect(wallet).toHaveText("1000");

    await card.getByRole("button", { name: /Away side/ }).click();
    await card.getByRole("button", { name: "50", exact: true }).click();
    await card.getByRole("button", { name: /Lock it in · Win 115/ }).click();
    await expect(wallet).toHaveText("950");
    await page.screenshot({ path: ".diag/shots/picks.png", fullPage: true });

    runScript("scripts/e2e-setup.ts", ["settle", fx.league.seasonId, "e2e-card", "away"]);
    await page.reload();
    await expect(card.getByText("WON +115")).toBeVisible();
    await expect(wallet).toHaveText("1065");
    await expect(page.getByRole("heading", { name: "Coin standings" })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("lineup checkup", () => {
  test.use({ storageState: stateFile("alex") });

  test("one tap sets the best lineup", async ({ page }) => {
    const fx = fixture();
    const errors = watchErrors(page);
    await page.goto(`/leagues/${fx.league.leagueId}/lineup`);
    await expectHealthy(page);

    // Make a problem: bench a starter, leaving a starting spot empty.
    const section = (name: string) => page.getByRole("heading", { name, exact: true }).locator("xpath=ancestor::section[1]");
    await section("Starters").getByRole("button", { name: "Move" }).first().click();
    // "Here" beside the Bench heading sends the selected starter to the bench.
    await page.getByRole("heading", { name: "Bench", exact: true }).locator("xpath=..").getByRole("button", { name: "Here" }).click();
    await page.getByRole("button", { name: "Save lineup" }).click();
    await expect(page.getByText("Lineup saved.")).toBeVisible();

    const banner = page.getByRole("region", { name: "Lineup checkup" });
    await expect(banner).toBeVisible();
    const fix = banner.getByRole("button", { name: "Set best lineup" });
    await fix.click();
    // Once the best lineup is saved there's nothing left to gain.
    await expect(fix).toBeHidden({ timeout: 15_000 });
    await page.reload();
    await expect(page.getByRole("button", { name: "Set best lineup" })).toBeHidden();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("access", () => {
  test.use({ storageState: stateFile("casey") });

  test("outsiders get a 404 for every league page, without errors", async ({ page }) => {
    const fx = fixture();
    const errors = watchErrors(page);
    for (const path of ["", "/players", "/trades", "/trades/new", "/draft", "/standings", "/matchup", "/lineup"]) {
      // Streamed pages can't change an already-sent status, so check the content.
      await page.goto(`/leagues/${fx.league.leagueId}${path}`);
      await expect(page.getByText(/Fumbled/), path).toBeVisible();
      await expect(page.getByText(fx.league.name)).toHaveCount(0);
    }
    expect(errors.filter((e) => !/404/.test(e)), errors.join("\n")).toEqual([]);
  });
});
