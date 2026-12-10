import { defaultSettings, type LeagueSettings } from "@/domain/settings";
import type { TestDb } from "./harness";

const YEAR = new Date().getUTCFullYear();

/** Create a user and finish onboarding (an adult, unless told otherwise). */
export async function createOnboardedUser(t: TestDb, name: string, birthYear = 1990): Promise<string> {
  const id = await t.createUser(`${name.toLowerCase().replace(/\W/g, "")}-${Math.random().toString(36).slice(2, 8)}@example.test`);
  await t.asUser(id, (tx) =>
    tx.query("select public.complete_onboarding($1, '🏈', '#334155', 1, $2, 'UTC')", [name, birthYear]),
  );
  return id;
}

export async function createLeague(
  t: TestDb,
  actor: string,
  { name = "Test League", teamCount = 10, settings }: { name?: string; teamCount?: number; settings?: LeagueSettings } = {},
): Promise<{ leagueId: string; seasonId: string }> {
  const s = settings ?? defaultSettings({ teamCount });
  const leagueId = await t.asService(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      "select public.create_league($1, $2, 'America/New_York', $3, $4, 'My Team') as id",
      [actor, name, YEAR, JSON.stringify(s)],
    );
    return rows[0].id;
  });
  const { rows } = await t.db.query<{ current_season_id: string }>(
    "select current_season_id from public.leagues where id = $1",
    [leagueId],
  );
  return { leagueId, seasonId: rows[0].current_season_id };
}

export async function createInvite(t: TestDb, actor: string, leagueId: string, opts: { maxUses?: number; expiresHours?: number; teamId?: string } = {}) {
  return t.asUser(actor, async (tx) => {
    const { rows } = await tx.query<{ code: string }>("select public.create_invite($1, $2, $3, $4) as code", [
      leagueId,
      opts.maxUses ?? 0,
      opts.expiresHours ?? 0,
      opts.teamId ?? null,
    ]);
    return rows[0].code;
  });
}

export async function join(t: TestDb, user: string, code: string) {
  return t.asUser(user, async (tx) => (await tx.query<{ id: string }>("select public.join_league($1) as id", [code])).rows[0].id);
}

export async function teamsOf(t: TestDb, seasonId: string) {
  const { rows } = await t.db.query<{ id: string; slot: number; name: string; managers: string[] | null; waiver_coins_remaining: number }>(
    `select t.id, t.slot, t.name, t.waiver_coins_remaining,
            (select array_agg(m.user_id::text) from public.team_managers m where m.team_id = t.id) as managers
       from public.teams t where t.season_id = $1 order by t.slot`,
    [seasonId],
  );
  return rows;
}

export { YEAR };
