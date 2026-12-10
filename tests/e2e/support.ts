import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

export const AUTH_DIR = join(__dirname, ".auth");
export const FIXTURE = join(AUTH_DIR, "fixture.json");

export interface E2EUser {
  id: string;
  email: string;
  password: string;
  name: string;
}

export interface Fixture {
  season: number;
  users: { alex: E2EUser; blake: E2EUser; casey: E2EUser };
  league: { leagueId: string; seasonId: string; teamIds: string[]; name: string };
  draftLeague: { leagueId: string; seasonId: string; teamIds: string[]; name: string };
}

export function fixture(): Fixture {
  return JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
}

export const stateFile = (user: keyof Fixture["users"]) => join(AUTH_DIR, `${user}.json`);

/** Run a repo script with .env.local and the server-only condition, like the pnpm scripts do. */
export function runScript(script: string, args: string[] = []): string {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  return execFileSync("node", ["--env-file-if-exists=.env.local", "--conditions=react-server", "--import", "tsx", script, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    timeout: 600_000,
  });
}

/** Fail on React/Next error overlays and server error pages. */
export async function expectHealthy(page: Page) {
  await expect(page.getByText(/something went wrong|application error|unhandled runtime error/i)).toHaveCount(0);
}

/** Collect console errors and failed responses for a page. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // Dev-only noise that isn't an app bug.
    if (/Download the React DevTools|\[Fast Refresh\]|webpack-hmr|favicon/i.test(text)) return;
    errors.push(text);
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("response", (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}
