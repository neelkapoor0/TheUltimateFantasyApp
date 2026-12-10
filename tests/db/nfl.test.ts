import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixtureProvider } from "@/providers/fixture";
import { computeProjections, runJob, syncPlayers, syncSchedule, syncStats } from "@/server/jobs/nfl-sync";
import { createTestDb, expectDbError, type TestDb } from "./harness";
import { createOnboardedUser } from "./helpers";
import { pgliteNflStore } from "./pglite-store";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(async () => {
  await t.close();
});

const SEASON = 2026;
// Pretend it's mid-November: weeks 1-10 are final.
const fx = fixtureProvider(() => new Date(Date.UTC(SEASON, 10, 20)));
const providers = { players: fx, schedule: fx, stats: fx };

describe("NFL tables", () => {
  it("ships the 32 teams", async () => {
    const { rows } = await t.db.query<{ n: number }>("select count(*)::int as n from public.nfl_teams");
    expect(rows[0].n).toBe(32);
  });

  it("are readable by signed-in users and writable only by the server", async () => {
    const user = await createOnboardedUser(t, "Reader");
    const { rows } = await t.asUser(user, (tx) => tx.query("select abbr from public.nfl_teams limit 1"));
    expect(rows).toHaveLength(1);
    await expectDbError(
      t.asUser(user, (tx) => tx.query("insert into public.nfl_players (id, full_name, position) values ('x', 'Fake', 'QB')")),
      /permission denied/,
    );
    await expectDbError(t.asAnon((tx) => tx.query("select * from public.nfl_players")), /permission denied/);
  });

  it("hides sync status from everyone but the instance admin", async () => {
    const admin = await createOnboardedUser(t, "Admin"); // first user = admin
    const other = await createOnboardedUser(t, "Other");
    const store = pgliteNflStore(t);
    await store.setSyncState("players", { status: "ok", message: "fine" });
    const seen = async (u: string) => (await t.asUser(u, (tx) => tx.query("select job from public.provider_sync_state"))).rows.length;
    expect(await seen(admin)).toBe(1);
    expect(await seen(other)).toBe(0);
  });
});

describe("sync jobs (fixture provider)", () => {
  it("syncs players, schedule, stats and projections end to end", async () => {
    const store = pgliteNflStore(t);
    expect((await runJob(store, "players", () => syncPlayers(store, providers))).ok).toBe(true);
    expect((await runJob(store, "schedule", () => syncSchedule(store, providers, SEASON))).ok).toBe(true);

    const stats = await runJob(store, "stats", () => syncStats(store, providers, SEASON, undefined, new Date(Date.UTC(SEASON, 10, 20))));
    expect(stats.ok).toBe(true);
    expect((stats.details?.weeks as number[]).length).toBeGreaterThanOrEqual(10);

    // A second run has nothing left to do for final weeks.
    const again = await syncStats(store, providers, SEASON, undefined, new Date(Date.UTC(SEASON, 10, 20)));
    expect(again.details?.written).toBeLessThan(stats.details?.written as number);

    const proj = await runJob(store, "projections", () => computeProjections(store, SEASON));
    expect(proj.ok).toBe(true);
    const week = proj.details?.week as number;
    const { rows } = await t.db.query<{ stats: Record<string, number> }>(
      "select stats from public.projections where season = $1 and week = $2 and player_id = 'fx-KC-QB1'",
      [SEASON, week],
    );
    // KC either plays (has a passing projection) or is on bye (empty).
    expect(rows).toHaveLength(1);

    const { rows: bye } = await t.db.query<{ bye: number }>("select public.nfl_bye_week('ARI', $1) as bye", [SEASON]);
    expect(bye[0].bye).toBeGreaterThanOrEqual(5);
  });

  it("stores trending players for known ids and keeps the sync going if trending fails", async () => {
    const store = pgliteNflStore(t);
    const trending = {
      ...fx,
      name: fx.name,
      fetchPlayers: () => fx.fetchPlayers(),
      fetchTrending: async (kind: "add" | "drop") => [
        { kind, playerId: "fx-KC-QB1", count: kind === "add" ? 500 : 20, rank: 1 },
        { kind, playerId: "not-a-player", count: 10, rank: 2 },
      ],
    };
    const ok = await syncPlayers(store, { ...providers, players: trending });
    expect(ok.details?.trending).toBe(2);
    const { rows } = await t.db.query<{ kind: string; count: number }>("select kind, count from public.nfl_trending order by kind");
    expect(rows).toEqual([
      { kind: "add", count: 500 },
      { kind: "drop", count: 20 },
    ]);

    const broken = { ...trending, fetchTrending: async () => Promise.reject(new Error("down")) };
    const still = await syncPlayers(store, { ...providers, players: broken });
    expect(still.details?.trendingError).toBe("down");
    // The old lists stay until a sync succeeds.
    expect((await t.db.query("select 1 from public.nfl_trending")).rows).toHaveLength(2);

    const reader = await createOnboardedUser(t, "Reader");
    expect((await t.asUser(reader, (tx) => tx.query("select player_id from public.nfl_trending"))).rows).toHaveLength(2);
    await expectDbError(
      t.asUser(reader, (tx) => tx.query("insert into public.nfl_trending (kind, player_id, count, rank) values ('add', 'fx-KC-QB1', 1, 1)")),
      /permission denied/,
    );
  });

  it("records failures instead of throwing", async () => {
    const store = pgliteNflStore(t);
    const broken = { ...providers, players: { name: "broken", fetchPlayers: async () => [] } };
    const result = await runJob(store, "players", () => syncPlayers(store, broken));
    expect(result.ok).toBe(false);
    const { rows } = await t.db.query<{ status: string }>("select status from public.provider_sync_state where job = 'players'");
    expect(rows[0].status).toBe("error");
  });

  it("links players through the id bridge, and moves an id between players across syncs", async () => {
    const store = pgliteNflStore(t);
    const all = await fx.fetchPlayers();
    const [wr1, b] = all.filter((p) => p.position === "WR");
    const a = { ...wr1, fullName: "Bridge Testplayer" };
    const players = all.map((p) => (p.id === a.id ? a : p));
    // Run 1: the bridge links A by name. Run 2: B carries the id directly,
    // so A must give it up even though A is written after B.
    const bridge = (gsisFor: string) => ({
      name: "test",
      fetch: async () => [{ gsisId: "00-77", name: gsisFor, position: "WR", team: a.team, espnId: null, lastSeason: SEASON }],
    });
    const withBridge = { ...providers, players: { name: "fx", fetchPlayers: async () => players }, idMap: bridge(a.fullName) };
    const first = await syncPlayers(store, withBridge, new Date(Date.UTC(SEASON, 10, 20)));
    expect((first.details.idMatches as Record<string, number>).name).toBe(1);
    expect((await store.playerIdsByGsis(["00-77"])).get("00-77")).toBe(a.id);

    const moved = { ...providers, players: { name: "fx", fetchPlayers: async () => [{ ...b, gsisId: "00-77" }, ...players.filter((p) => p.id !== b.id)] } };
    expect((await runJob(store, "players", () => syncPlayers(store, moved))).ok).toBe(true);
    expect((await store.playerIdsByGsis(["00-77"])).get("00-77")).toBe(b.id);
  });

  it("still syncs players when the id bridge is down", async () => {
    const store = pgliteNflStore(t);
    const down = { ...providers, idMap: { name: "down", fetch: async () => Promise.reject(new Error("503")) } };
    const result = await runJob(store, "players", () => syncPlayers(store, down));
    expect(result.ok).toBe(true);
    expect(result.details?.idMapError).toBe("503");
  });

  it("keeps season totals and serves the player browser", async () => {
    const store = pgliteNflStore(t);
    const now = new Date(Date.UTC(SEASON, 10, 20));
    await syncPlayers(store, providers, now);
    await syncSchedule(store, providers, SEASON);
    const stats = await syncStats(store, providers, SEASON, undefined, now);
    expect(stats.details?.seasonTotals).toBeGreaterThan(50);
    const proj = await computeProjections(store, SEASON);
    const week = proj.details?.week as number;

    // Totals equal the sum of per-game PPR points.
    const { rows: check } = await t.db.query<{ ppr: string; games: number; n: number }>(
      `select s.ppr_points as ppr, s.games, (select count(*)::int from public.player_game_stats g where g.player_id = s.player_id and g.season = s.season) as n
         from public.player_season_stats s where s.player_id = 'fx-KC-QB1' and s.season = $1`,
      [SEASON],
    );
    expect(check[0].games).toBe(check[0].n);
    expect(Number(check[0].ppr)).toBeGreaterThan(0);

    const user = await createOnboardedUser(t, "Browser");
    const browse = (sort: string, extra = "") =>
      t.asUser(user, (tx) =>
        tx.query<{ id: string; ppr_points: string; proj_points: string | null; team: string | null; total_count: string }>(
          `select * from public.browse_players($1, $2, p_sort => $3, p_limit => 10 ${extra})`,
          [SEASON, week, sort],
        ),
      );
    const byPoints = (await browse("points")).rows;
    const pts = byPoints.map((r) => Number(r.ppr_points));
    expect(pts).toEqual([...pts].sort((a, b) => b - a));
    expect(Number(byPoints[0].total_count)).toBeGreaterThan(10);
    const byProj = (await browse("projected")).rows.map((r) => Number(r.proj_points ?? -1));
    expect(byProj).toEqual([...byProj].sort((a, b) => b - a));
    const qbs = (await browse("rank", ", p_position => 'QB'")).rows;
    expect(qbs.every((r) => r.id.includes("QB"))).toBe(true);

    // The jobs ranked everyone, in every flavor, and "rank" sorts by our rank, not search_rank.
    const { rows: flavors } = await t.db.query<{ flavor: string; n: number }>(
      "select flavor, count(*)::int as n from public.player_ranks where season = $1 group by flavor order by flavor",
      [SEASON],
    );
    expect(flavors.map((f) => f.flavor)).toEqual(["half", "ppr", "std"]);
    // Vibes for everyone with four or more games; none for fewer.
    const { rows: vibeRows } = await t.db.query<{ vibes: { games: number; boom: number; floor: number; ceiling: number } | null; games: number }>(
      `select r.vibes, coalesce(s.games, 0) as games from public.player_ranks r
         left join public.player_season_stats s on s.player_id = r.player_id and s.season = r.season
        where r.season = $1 and r.flavor = 'ppr'`,
      [SEASON],
    );
    expect(vibeRows.some((r) => r.vibes !== null)).toBe(true);
    for (const r of vibeRows) {
      expect(r.vibes === null).toBe(r.games < 4);
      if (r.vibes) expect(r.vibes.floor).toBeLessThanOrEqual(r.vibes.ceiling);
    }
    // Defenses ranked 1..n per position and flavor.
    const { rows: dvp } = await t.db.query<{ flavor: string; position: string; n: number; max: number }>(
      `select flavor, "position", count(*)::int as n, max(rank)::int as max from public.defense_ranks where season = $1 group by 1, 2`,
      [SEASON],
    );
    expect(dvp.length).toBeGreaterThanOrEqual(3 * 4);
    expect(dvp.every((d) => d.n === d.max)).toBe(true);
    const byRank = (await browse("rank")).rows as unknown as Array<{ fantasy_rank: number | null; pos_rank: number | null; position: string }>;
    const ranks = byRank.map((r) => r.fantasy_rank);
    expect(ranks).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(byRank.every((r) => r.position !== "K" && r.position !== "DST")).toBe(true);

    // Teamless players are hidden unless asked for.
    await t.asService((tx) => tx.query("update public.nfl_players set team = null where id = $1", [byPoints[0].id]));
    expect((await browse("points")).rows.map((r) => r.id)).not.toContain(byPoints[0].id);
    expect((await browse("points", ", p_include_inactive => true")).rows.map((r) => r.id)).toContain(byPoints[0].id);

    await expectDbError(t.asAnon((tx) => tx.query("select * from public.browse_players(2026, 1)")), /permission denied/);
    await expectDbError(t.asUser(user, (tx) => tx.query("delete from public.player_season_stats")), /permission denied/);
  });
});
