/**
 * Build a demo league: fake managers, a snake draft by rank, opening-week
 * lineups and a schedule. Used by `pnpm seed:demo` and the end-to-end tests.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { autoDraft, type DraftablePlayer } from "@/domain/draft";
import { optimalLineup } from "@/domain/lineup";
import { flavorForReception } from "@/domain/rankings";
import { roundRobin, startWeekRange } from "@/domain/schedule";
import { defaultSettings, parseSettings, type Position } from "@/domain/settings";
import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";

// Emojis and colors come from the built-in presets (src/lib/avatars.ts), like real picks.
const MANAGERS = [
  { name: "Gridiron Gus", emoji: "🦬", color: "#f97316", team: "Bison Stampede" },
  { name: "Blitz Betty", emoji: "⚡", color: "#8b5cf6", team: "Lightning Lane" },
  { name: "Coach Kit", emoji: "🐺", color: "#78716c", team: "Wolf Formation" },
  { name: "Punt Queen", emoji: "👑", color: "#ec4899", team: "Royal Return" },
  { name: "Endzone Ed", emoji: "🐬", color: "#06b6d4", team: "Dolphin Kick" },
  { name: "Huddle Hal", emoji: "🦅", color: "#84cc16", team: "Sky Patrol" },
  { name: "Snap Sam", emoji: "🐊", color: "#22c55e", team: "Swamp Snappers" },
  { name: "Redzone Rae", emoji: "🔥", color: "#ef4444", team: "Hot Routes" },
  { name: "Fumble Finn", emoji: "🧊", color: "#3b82f6", team: "Ice Breakers" },
  { name: "Audible Ava", emoji: "🎯", color: "#f59e0b", team: "Bullseye Brigade" },
  { name: "Lateral Lou", emoji: "🐴", color: "#d946ef", team: "Dark Horses" },
  { name: "Spiral Sky", emoji: "🌪️", color: "#14b8a6", team: "Tight Spirals" },
  { name: "Sack Sasha", emoji: "🐻", color: "#334155", team: "Bear Crawl" },
  { name: "Option Ollie", emoji: "🦖", color: "#6366f1", team: "Dino Defense" },
  { name: "Kickoff Kai", emoji: "🚀", color: "#f97316", team: "Launch Crew" },
];

// 9 starters' worth plus depth: 15 of the default 17 spots, leaving room to add.
// 16 players: the ESPN roster's 9 starters + 7 bench.
const NEEDS: Record<Position, number> = { QB: 2, RB: 5, WR: 5, TE: 2, K: 1, DST: 1 };

/** Unwrap a Supabase result, failing loudly on errors. Writes return no data, so null is fine there. */
type Result = { data: unknown; error: { message: string } | null };

export function must<T = unknown>(result: Result, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data as T;
}

export function row<T>(result: Result, what: string): T {
  const data = must<T | null>(result, what);
  if (data === null || data === undefined) throw new Error(`${what}: nothing found`);
  return data;
}

export async function findUserByEmail(db: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`list users: ${error.message}`);
    const hit = data.users.find((u) => u.email === email);
    if (hit) return hit.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

async function demoManager(db: SupabaseClient, i: number, prefix: string): Promise<string> {
  const m = MANAGERS[i];
  const email = `${prefix}-${i + 1}@example.test`;
  let id = await findUserByEmail(db, email);
  if (!id) {
    const { data, error } = await db.auth.admin.createUser({
      email,
      // Random and never shown: demo managers aren't meant to sign in.
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
    });
    if (error || !data.user) throw new Error(`create ${email}: ${error?.message}`);
    id = data.user.id;
  }
  must(
    await db
      .from("profiles")
      .update({
        display_name: m.name,
        avatar_emoji: m.emoji,
        avatar_color: m.color,
        birth_month: 1,
        birth_year: 1990,
        time_zone: "America/New_York",
        onboarded_at: new Date().toISOString(),
      })
      .eq("id", id),
    `profile for ${email}`,
  );
  return id;
}

export interface SeedOptions {
  ownerId: string;
  teamCount?: number;
  season: number;
  startWeek?: number;
  name?: string;
  /** Email prefix for fake managers: `${prefix}-N@example.test`. */
  managerPrefix?: string;
  /** "regular": drafted, scheduled and started. "predraft": teams only, ready for a live draft. */
  phase?: "regular" | "predraft";
}

export async function seedDemoLeague(db: SupabaseClient, opts: SeedOptions) {
  const teamCount = Math.max(4, Math.min(16, opts.teamCount ?? 10));
  const settings = defaultSettings({ teamCount });
  // Demo leagues often start mid-season: no trade deadline, and a short
  // review window so trades can be tried out the same day.
  settings.trades.deadlineWeek = null;
  settings.trades.reviewHours = 1;
  settings.trades.vetoMode = "commissioner";
  if ((opts.phase ?? "regular") === "predraft") {
    // Drafting late in the NFL season: a short season (2 weeks + a final)
    // still fits in the weeks that are left. Quick clocks for testing.
    settings.schedule.regularSeasonWeeks = 2;
    settings.schedule.playoffTeams = 2;
    settings.draft.pickSeconds = 30;
  }
  const weeks = settings.schedule.regularSeasonWeeks;
  // Replays score past weeks on purpose, so the seed may start before the current week.
  const startWeek = Math.max(1, Math.min(startWeekRange(settings, 1).last, opts.startWeek ?? 1));
  const phase = opts.phase ?? "regular";

  const players: DraftablePlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = row<Array<{ id: string; position: Position; search_rank: number | null }>>(
      await db
        .from("nfl_players")
        .select("id, position, search_rank")
        .eq("active", true)
        .not("team", "is", null)
        .order("search_rank", { ascending: true, nullsFirst: false })
        .range(from, from + 999),
      "players",
    );
    players.push(...rows.map((p) => ({ id: p.id, position: p.position, rank: p.search_rank })));
    if (rows.length < 1000) break;
  }
  // Draft by our own fantasy rankings (search_rank is Sleeper's search popularity);
  // players without a rank go after every ranked one, in search order.
  const ranks = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const rows = row<Array<{ player_id: string; overall: number }>>(
      await db
        .from("player_ranks")
        .select("player_id, overall")
        .eq("season", opts.season)
        .eq("flavor", flavorForReception(settings.scoring.points.rec))
        .range(from, from + 999),
      "ranks",
    );
    for (const r of rows) ranks.set(r.player_id, r.overall);
    if (rows.length < 1000) break;
  }
  if (ranks.size) {
    for (const p of players) p.rank = ranks.get(p.id) ?? 100000 + (p.rank ?? 99999);
    players.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  }
  if (players.length < teamCount * 15) throw new Error(`Only ${players.length} players found. Run \`pnpm sync:nfl players\` first.`);

  const managers: string[] = [];
  for (let i = 0; i < teamCount - 1; i++) managers.push(await demoManager(db, i, opts.managerPrefix ?? "demo-manager"));

  const name = opts.name ?? `Demo League ${new Date().toISOString().slice(5, 10)}`;
  const leagueId = must<string>(
    await db.rpc("create_league", {
      p_actor: opts.ownerId,
      p_name: name,
      p_time_zone: "America/New_York",
      p_season: opts.season,
      p_settings: settings,
      p_team_name: "Commish Crew",
    }),
    "create league",
  );
  const league = row<{ current_season_id: string }>(await db.from("leagues").select("current_season_id").eq("id", leagueId).single(), "league");
  const seasonId = league.current_season_id;
  const teams = row<Array<{ id: string; slot: number }>>(await db.from("teams").select("id, slot").eq("season_id", seasonId).order("slot"), "teams");

  // Fake managers take teams 2..N (direct writes: join_league needs a signed-in user).
  for (let i = 0; i < managers.length; i++) {
    const team = teams[i + 1];
    const m = MANAGERS[i];
    must(await db.from("league_members").insert({ league_id: leagueId, user_id: managers[i], role: "manager" }), "member");
    must(await db.from("team_managers").insert({ team_id: team.id, season_id: seasonId, user_id: managers[i] }), "manager");
    must(await db.from("teams").update({ name: m.team, logo_emoji: m.emoji, logo_color: m.color }).eq("id", team.id), "team");
  }
  const teamIds = teams.map((t) => t.id);
  if (phase === "predraft") {
    // The fake managers will never open the app: their teams draft on autopilot.
    const rounds = Object.entries(settings.roster.slots).reduce((n, [slot, count]) => n + (slot === "IR" ? 0 : count), 0);
    must(
      await db.from("drafts").insert({
        season_id: seasonId,
        type: settings.draft.type,
        mode: settings.draft.mode,
        pick_seconds: settings.draft.pickSeconds,
        rounds,
        team_order: teamIds,
        auto_teams: teamIds.slice(1),
      }),
      "draft",
    );
    return { leagueId, seasonId, teamIds, name, rostered: 0, matchups: 0, startWeek };
  }

  // An automatic snake draft by rank.
  const draft = autoDraft(teamIds, players, NEEDS);
  const byId = new Map(players.map((p) => [p.id, p]));
  const roster = [...draft].flatMap(([teamId, ids]) => ids.map((player_id) => ({ season_id: seasonId, team_id: teamId, player_id, acquired_via: "draft" })));
  must(await db.from("roster_entries").insert(roster), "rosters");

  // Opening-week lineups: best-ranked players start.
  const lineups = [...draft].flatMap(([teamId, ids]) => {
    const pool = ids.map((id) => ({ playerId: id, position: byId.get(id)!.position, points: 10000 - (byId.get(id)!.rank ?? 9999) }));
    return optimalLineup(pool, settings.roster.slots).map((a) => ({ team_id: teamId, season_id: seasonId, week: startWeek, player_id: a.playerId, slot: a.slot }));
  });
  must(await db.from("lineup_entries").insert(lineups), "lineups");

  const schedule = roundRobin(teamIds, weeks, Date.now() % 100000).map((m) => ({ ...m, week: m.week + startWeek - 1 }));
  must(await db.rpc("create_schedule", { p_actor: opts.ownerId, p_season: seasonId, p_matchups: schedule }), "schedule");
  must(await db.from("league_seasons").update({ phase: "regular" }).eq("id", seasonId), "start season");
  return { leagueId, seasonId, teamIds, name, rostered: roster.length, matchups: schedule.length, startWeek };
}

/**
 * One finished trade between two fake managers, dated `at`, so the Trades tab
 * has grades and "since the trade" receipts to show. Runs the real
 * execute_trade (roster moves, lineups, position limits), then backdates it.
 * Team 2's best RB goes for team 3's best WR.
 */
export async function seedDemoTrade(db: SupabaseClient, seasonId: string, teamIds: string[], season: number, at: string): Promise<string> {
  const [a, b] = [teamIds[1], teamIds[2]];
  const best = async (team: string, position: Position) => {
    const ids = row<Array<{ player_id: string }>>(await db.from("roster_entries").select("player_id").eq("team_id", team), "roster").map((r) => r.player_id);
    const ranked = row<Array<{ player_id: string; overall: number; nfl_players: { position: string } }>>(
      await db.from("player_ranks").select("player_id, overall, nfl_players!inner(position)").eq("season", season).eq("flavor", "ppr").eq("nfl_players.position", position).in("player_id", ids).order("overall").limit(1),
      "ranks",
    );
    if (!ranked[0]) throw new Error(`No ${position} on team ${team}`);
    return ranked[0].player_id;
  };
  const [rb, wr] = [await best(a, "RB"), await best(b, "WR")];
  const { data: by } = await db.from("team_managers").select("user_id").eq("team_id", a).limit(1).maybeSingle();
  const trade = row<{ id: string }>(
    await db.from("trades").insert({ season_id: seasonId, proposer_team_id: a, receiver_team_id: b, status: "in_review", proposed_by: by?.user_id ?? null }).select("id").single(),
    "trade",
  );
  must(await db.from("trade_items").insert([{ trade_id: trade.id, player_id: rb, from_team_id: a }, { trade_id: trade.id, player_id: wr, from_team_id: b }]), "trade items");
  const { data: result, error } = await db.rpc("execute_trade", { p_trade: trade.id });
  if (error) throw new Error(`execute trade: ${error.message}`);
  const { data: done } = await db.from("trades").select("status").eq("id", trade.id).single();
  if (done?.status !== "completed") throw new Error(`Demo trade did not go through: ${result ?? done?.status}`);
  must(await db.from("trades").update({ created_at: at, responded_at: at, processed_at: at }).eq("id", trade.id), "backdate trade");
  // The league's moves list shows the trade's transaction, so date that too.
  must(
    await db.from("transactions").update({ created_at: at }).eq("season_id", seasonId).eq("kind", "trade").eq("team_id", a).eq("other_team_id", b).gte("created_at", new Date(Date.now() - 3_600_000).toISOString()),
    "backdate trade move",
  );
  return trade.id;
}

/**
 * Fake managers who actually set their lineups: for each week, every team in
 * a demo league (one with demo-manager accounts) starts its best players by
 * their average over the earlier weeks, and nobody on bye unless the
 * roster has no one else for the slot. Each week uses the roster as it was
 * then, so a traded player starts for his old team before the trade. Run
 * before scoring those weeks (`pnpm replay --demo-lineups`). From `currentWeek` on, only the
 * fake managers' teams are set, so your own team is yours to manage. Real
 * leagues are never touched.
 */
export async function setDemoLineups(
  db: SupabaseClient,
  season: number,
  weeks: number[],
  playing: Map<number, Set<string>>,
  { currentWeek = Infinity, managerPrefix = "demo-manager" }: { currentWeek?: number; managerPrefix?: string } = {},
): Promise<number> {
  const demoUsers: string[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`list users: ${error.message}`);
    demoUsers.push(...data.users.filter((u) => u.email?.startsWith(`${managerPrefix}-`)).map((u) => u.id));
    if (data.users.length < 1000) break;
  }
  if (demoUsers.length === 0) return 0;
  const managed = row<Array<{ season_id: string; team_id: string }>>(await db.from("team_managers").select("season_id, team_id").in("user_id", demoUsers), "demo teams");
  const fakeTeams = new Set(managed.map((m) => m.team_id));
  const seasonIds = [...new Set(managed.map((m) => m.season_id))];
  const seasons = row<Array<{ id: string; settings: unknown }>>(
    await db.from("league_seasons").select("id, settings").in("id", seasonIds.length ? seasonIds : ["00000000-0000-0000-0000-000000000000"]).eq("season", season),
    "demo seasons",
  );
  let written = 0;
  for (const s of seasons) {
    const parsed = parseSettings(s.settings);
    if (!parsed.ok) continue;
    const settings = parsed.settings;
    const roster = row<Array<{ team_id: string; player_id: string; nfl_players: { position: Position; team: string | null } }>>(
      await db.from("roster_entries").select("team_id, player_id, nfl_players!inner(position, team)").eq("season_id", s.id),
      "demo rosters",
    );
    const ids = [...new Set(roster.map((r) => r.player_id))];
    const points = new Map<string, Map<number, number>>();
    for (let from = 0; ; from += 1000) {
      const stats = row<Array<{ player_id: string; week: number; stats: StatLine }>>(
        await db.from("player_game_stats").select("player_id, week, stats").eq("season", season).in("player_id", ids).range(from, from + 999),
        "demo stats",
      );
      const pos = new Map(roster.map((r) => [r.player_id, r.nfl_players.position]));
      for (const st of stats) {
        const byWeek = points.get(st.player_id) ?? new Map<number, number>();
        byWeek.set(st.week, fantasyPoints(st.stats, settings.scoring, pos.get(st.player_id)));
        points.set(st.player_id, byWeek);
      }
      if (stats.length < 1000) break;
    }
    // Rosters as of each week: a player traded later still belongs to his old team.
    const trades = row<Array<{ processed_at: string; trade_items: Array<{ player_id: string; from_team_id: string }> }>>(
      await db.from("trades").select("processed_at, trade_items(player_id, from_team_id)").eq("season_id", s.id).eq("status", "completed").order("processed_at", { ascending: false }),
      "demo trades",
    );
    const weekStart = new Map<number, number>();
    if (trades.length > 0) {
      const games = row<Array<{ week: number; kickoff: string }>>(await db.from("nfl_games").select("week, kickoff").eq("season", season), "demo kickoffs");
      for (const g of games) weekStart.set(g.week, Math.min(weekStart.get(g.week) ?? Infinity, Date.parse(g.kickoff)));
    }
    const ownerAt = (week: number) => {
      const owner = new Map(roster.map((r) => [r.player_id, r.team_id]));
      for (const t of trades) {
        if (Date.parse(t.processed_at) < (weekStart.get(week) ?? Infinity)) continue;
        for (const item of t.trade_items) owner.set(item.player_id, item.from_team_id);
      }
      return owner;
    };
    const teams = [...new Set(roster.map((r) => r.team_id))];
    for (const week of weeks) {
      const onField = playing.get(week) ?? new Set<string>();
      const owner = ownerAt(week);
      for (const teamId of teams) {
        if (week >= currentWeek && !fakeTeams.has(teamId)) continue;
        const pool = roster
          .filter((r) => owner.get(r.player_id) === teamId)
          .map((r) => {
            const earlier = [...(points.get(r.player_id) ?? new Map<number, number>())].filter(([w]) => w < week).map(([, p]) => p);
            const avg = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : 5;
            return { playerId: r.player_id, position: r.nfl_players.position, points: r.nfl_players.team && onField.has(r.nfl_players.team) ? avg : -1 };
          });
        const lineup = optimalLineup(pool, settings.roster.slots).map((a) => ({ team_id: teamId, season_id: s.id, week, player_id: a.playerId, slot: a.slot }));
        must(await db.from("lineup_entries").delete().eq("team_id", teamId).eq("week", week), "clear lineup");
        must(await db.from("lineup_entries").insert(lineup), "demo lineup");
        written++;
      }
    }
  }
  return written;
}
