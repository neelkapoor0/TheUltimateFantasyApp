import "server-only";
import { cache } from "react";
import { teamWeeks } from "@/domain/insights";
import {
  highScoreCard,
  highScoreLine,
  highScoreOutcome,
  matchupCard,
  nflGameCard,
  nflGameChance,
  pickDuels,
  topScorerCard,
  topScorerOutcome,
  twoWayOutcome,
  type CardDraft,
  type CardKind,
  type CardOption,
  type DuelCandidate,
  type NflTeamForm,
  type Outcome,
} from "@/domain/picks";
import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";
import type { Position } from "@/domain/settings/schema";
import { winChance } from "@/features/commentary";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { shortName } from "@/server/broadcast";
import { seasonSeed, type FeedCard } from "@/server/insights";
import { fill } from "@/copy/en";
import { picksCopy } from "@/copy/picks";
import type { LeagueDetail } from "@/server/leagues";
import { getWeekView, matchupScore } from "@/server/matchups";

/**
 * Coin picks, server side. Cards are built and settled lazily when someone
 * opens the app (and by the scoring job): the scheduled jobs call a deployed
 * app, so a laptop-only install would otherwise never create or settle them.
 * Callers have already checked league membership (getLeague).
 */

export interface PickCard {
  id: string;
  week: number;
  kind: CardKind;
  title: string;
  subtitle: string | null;
  options: CardOption[];
  locksAt: string;
  status: "open" | "settled" | "void";
  result: string | null;
  /** Past its lock time (by this server's clock; the database re-checks). */
  locked: boolean;
}

export interface MyPick {
  id: string;
  cardId: string;
  option: string;
  amount: number;
  multiplier: number;
  reward: number | null;
  status: "open" | "won" | "lost" | "void";
}

export const coinPicksOn = (league: LeagueDetail, instanceOn: boolean) =>
  instanceOn && league.settings.fun.coinPicks.enabled && (league.phase === "regular" || league.phase === "playoffs" || league.phase === "complete");

/**
 * Build this week's cards if there are none yet, then settle whatever is
 * due. Once per request. Returns the week the cards are for.
 */
export const syncPicks = cache(async (league: LeagueDetail): Promise<number | null> => {
  let week: number | null = null;
  try {
    const admin = createAdminClient();
    const view = await getWeekView(league);
    week = view.week;
    const { count } = await admin.from("pick_cards").select("id", { count: "exact", head: true }).eq("season_id", league.seasonId).eq("week", view.week);
    if (!count && (league.phase === "regular" || league.phase === "playoffs")) {
      const cards = await buildCards(league, view);
      if (cards.length) {
        const { error } = await admin.rpc("save_pick_cards", {
          p_season: league.seasonId,
          p_week: view.week,
          p_cards: cards.map((c) => ({ kind: c.kind, ref: c.ref, title: c.title, subtitle: c.subtitle ?? null, locks_at: c.locksAt, options: c.options })),
        });
        if (error) console.error("[picks] save", error.message);
      }
    }
    await settleDue(league);
  } catch (e) {
    // Picks never break a page.
    console.error("[picks] sync", e instanceof Error ? e.message : e);
  }
  return week;
});

type View = Awaited<ReturnType<typeof getWeekView>>;

async function buildCards(league: LeagueDetail, view: View): Promise<CardDraft[]> {
  const admin = createAdminClient();
  const now = Date.now();
  const games = [...view.scores.games].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const firstKickoff = games[0]?.kickoff;
  if (!firstKickoff) return [];
  // Matchup and league cards lock at the week's first kickoff; once that's
  // passed, only games and duels still to come get cards.
  const weekOpen = Date.parse(firstKickoff) > now;
  const seed = (seasonSeed(league.seasonId) + view.week * 7919) >>> 0;
  const teamName = (id: string) => league.teams.find((t) => t.id === id)?.name ?? "?";
  const cards: CardDraft[] = [];

  // 1. League matchups.
  const playing: Array<{ id: string; name: string; projected: number }> = [];
  for (const m of view.matchups) {
    const s = matchupScore(view, m);
    playing.push({ id: s.home.teamId, name: teamName(s.home.teamId), projected: s.home.projected });
    if (!s.away) continue;
    playing.push({ id: s.away.teamId, name: teamName(s.away.teamId), projected: s.away.projected });
    if (!weekOpen) continue;
    cards.push(
      matchupCard(
        { id: m.id, home: { name: teamName(s.home.teamId), projected: s.home.projected }, away: { name: teamName(s.away.teamId), projected: s.away.projected } },
        winChance(s.home, s.away),
        firstKickoff,
      ),
    );
  }

  // 2. League props, from this league's own history.
  const { data: history } = await admin.from("matchups").select("week, home_team_id, away_team_id, home_points, away_points, is_final").eq("season_id", league.seasonId).eq("is_final", true);
  const past = teamWeeks(
    (history ?? []).map((h) => ({ week: h.week, home: h.home_team_id, away: h.away_team_id, homePoints: Number(h.home_points), awayPoints: Number(h.away_points), final: true })),
  );
  const highs = new Map<number, number>();
  for (const w of past) highs.set(w.week, Math.max(highs.get(w.week) ?? 0, w.points));
  const pts = past.map((w) => w.points);
  const mean = pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : 100;
  const spread = pts.length > 2 ? Math.max(12, Math.sqrt(pts.reduce((n, x) => n + (x - mean) ** 2, 0) / (pts.length - 1))) : 20;
  if (weekOpen && playing.length >= 3) {
    cards.push(topScorerCard(playing, spread, seed, view.week, firstKickoff));
    cards.push(highScoreCard(playing, highScoreLine([...highs.values()]), spread, seed + 1, view.week, firstKickoff));
  }

  // 3. NFL games still to kick off.
  const { data: results } = await admin.from("nfl_games").select("home_team, away_team, home_score, away_score").eq("season", league.season).eq("status", "final");
  const form = new Map<string, NflTeamForm>();
  const add = (team: string, pf: number, pa: number) => {
    const f = form.get(team) ?? { pointsFor: 0, pointsAgainst: 0, games: 0 };
    form.set(team, { pointsFor: f.pointsFor + pf, pointsAgainst: f.pointsAgainst + pa, games: f.games + 1 });
  };
  for (const g of results ?? []) {
    if (g.home_score === null || g.away_score === null) continue;
    add(g.home_team, g.home_score, g.away_score);
    add(g.away_team, g.away_score, g.home_score);
  }
  for (const g of games) {
    if (Date.parse(g.kickoff) <= now || g.status !== "scheduled") continue;
    cards.push(nflGameCard(g, nflGameChance(form.get(g.homeTeam), form.get(g.awayTeam))));
  }

  // 4. Player duels from this week's projections, in the league's scoring.
  const kickoffOf = new Map<string, string>();
  for (const g of games) {
    kickoffOf.set(g.homeTeam, g.kickoff);
    kickoffOf.set(g.awayTeam, g.kickoff);
  }
  const { data: proj } = await admin
    .from("projections")
    .select("player_id, stats, ppr_points, nfl_players!inner(full_name, position, team, injury_status, active)")
    .eq("season", league.season)
    .eq("week", view.week)
    .eq("source", "in_house")
    .gte("ppr_points", 8)
    .order("ppr_points", { ascending: false })
    .limit(160);
  const { data: rostered } = await admin.from("roster_entries").select("player_id").eq("season_id", league.seasonId);
  const owned = new Set((rostered ?? []).map((r) => r.player_id as string));
  const candidates: DuelCandidate[] = [];
  for (const p of proj ?? []) {
    const info = p.nfl_players as unknown as { full_name: string; position: Position; team: string | null; injury_status: string | null; active: boolean };
    const kickoff = info.team ? kickoffOf.get(info.team) : undefined;
    if (!info.team || !kickoff || !info.active || Date.parse(kickoff) <= now) continue;
    if (info.injury_status && /^(out|ir|doubtful|sus|pup|na)/i.test(info.injury_status)) continue;
    if (info.position === "K" || info.position === "DST") continue;
    candidates.push({
      id: p.player_id as string,
      name: info.full_name,
      shortName: shortName(info.full_name),
      position: info.position,
      team: info.team,
      projected: Math.round(fantasyPoints(p.stats as StatLine, league.settings.scoring, info.position) * 10) / 10,
      kickoff,
      rostered: owned.has(p.player_id as string),
    });
  }
  cards.push(...pickDuels(candidates, seed + 2, 4));
  return cards;
}

/** Settle every card past its lock whose result is known. */
async function settleDue(league: LeagueDetail): Promise<number> {
  const admin = createAdminClient();
  const { data: due } = await admin.from("pick_cards").select("id, week, kind, ref, title, options").eq("season_id", league.seasonId).eq("status", "open").lte("locks_at", new Date().toISOString());
  if (!due?.length) return 0;
  let settled = 0;
  const weeks = [...new Set(due.map((c) => c.week as number))];
  const { data: matchups } = await admin
    .from("matchups")
    .select("id, week, home_team_id, away_team_id, home_points, away_points, is_final")
    .eq("season_id", league.seasonId)
    .in("week", weeks);
  for (const card of due) {
    const outcome = await outcomeFor(league, card as { id: string; week: number; kind: CardKind; ref: string; title: string }, matchups ?? []);
    if (outcome === undefined) continue;
    const { data, error } = await admin.rpc("settle_pick_card", { p_card: card.id, p_result: outcome });
    if (error) console.error("[picks] settle", error.message);
    else if (data) settled++;
  }
  return settled;
}

type MatchupRow = { id: string; week: number; home_team_id: string; away_team_id: string | null; home_points: number; away_points: number; is_final: boolean };

async function outcomeFor(league: LeagueDetail, card: { week: number; kind: CardKind; ref: string; title: string }, matchups: MatchupRow[]): Promise<Outcome> {
  const admin = createAdminClient();
  const week = matchups.filter((m) => m.week === card.week);
  const weekDone = week.length > 0 && week.every((m) => m.is_final);
  switch (card.kind) {
    case "matchup": {
      const m = week.find((x) => x.id === card.ref);
      return m ? twoWayOutcome(m.is_final, Number(m.home_points), Number(m.away_points), ["home", "away"]) : null;
    }
    case "top_scorer": {
      const pts = new Map<string, number>();
      for (const m of week) {
        pts.set(m.home_team_id, Number(m.home_points));
        if (m.away_team_id) pts.set(m.away_team_id, Number(m.away_points));
      }
      return topScorerOutcome(weekDone, pts);
    }
    case "high_score": {
      const line = Number(/(\d+)\+/.exec(card.title)?.[1] ?? NaN);
      if (!Number.isFinite(line)) return null;
      return highScoreOutcome(weekDone, week.flatMap((m) => [Number(m.home_points), ...(m.away_team_id ? [Number(m.away_points)] : [])]), line);
    }
    case "nfl_game": {
      const { data: g } = await admin.from("nfl_games").select("status, home_score, away_score").eq("id", card.ref).maybeSingle();
      if (!g) return null;
      return twoWayOutcome(g.status === "final" && g.home_score !== null, g.home_score ?? 0, g.away_score ?? 0, ["home", "away"]);
    }
    case "duel": {
      const ids = card.ref.split("|");
      const { data: players } = await admin.from("nfl_players").select("id, position, team").in("id", ids);
      const { data: stats } = await admin.from("player_game_stats").select("player_id, game_id, stats").eq("season", league.season).eq("week", card.week).in("player_id", ids);
      const teams = (players ?? []).map((p) => p.team).filter(Boolean) as string[];
      const { data: games } = await admin.from("nfl_games").select("home_team, away_team, status").eq("season", league.season).eq("week", card.week);
      const done = teams.every((t) => (games ?? []).some((g) => (g.home_team === t || g.away_team === t) && g.status === "final"));
      // Box scores land overnight: wait for both players' lines unless their game is long over.
      const points = (id: string) => {
        const pos = (players ?? []).find((p) => p.id === id)?.position as Position | undefined;
        return (stats ?? []).filter((s) => s.player_id === id).reduce((n, s) => n + (pos ? fantasyPoints(s.stats as StatLine, league.settings.scoring, pos) : 0), 0);
      };
      const haveLines = ids.every((id) => (stats ?? []).some((s) => s.player_id === id)) || weekDone;
      const [a, b] = ids;
      return twoWayOutcome(done && haveLines, points(a), points(b), [a, b]);
    }
  }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function weekCards(seasonId: string, week: number): Promise<PickCard[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("pick_cards").select("id, week, kind, title, subtitle, options, locks_at, status, result").eq("season_id", seasonId).eq("week", week).order("locks_at").order("kind");
  const now = Date.now();
  return (data ?? []).map((c) => ({
    id: c.id,
    locked: Date.parse(c.locks_at) <= now || c.status !== "open",
    week: c.week,
    kind: c.kind as CardKind,
    title: c.title,
    subtitle: c.subtitle,
    options: c.options as CardOption[],
    locksAt: c.locks_at,
    status: c.status as PickCard["status"],
    result: c.result,
  }));
}

export async function myPicks(seasonId: string, userId: string): Promise<MyPick[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("coin_picks").select("id, card_id, option, amount, multiplier, reward, status").eq("season_id", seasonId).eq("user_id", userId);
  return (data ?? []).map((p) => ({ id: p.id, cardId: p.card_id, option: p.option, amount: p.amount, multiplier: Number(p.multiplier), reward: p.reward, status: p.status as MyPick["status"] }));
}

export async function myWallet(seasonId: string): Promise<number | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_coin_wallet", { p_season: seasonId });
  if (error) return null;
  return (data as number | null) ?? null;
}

export interface CoinStanding {
  userId: string;
  name: string;
  emoji: string;
  color: string;
  balance: number;
  inPlay: number;
  won: number;
  lost: number;
}

export async function coinStandings(seasonId: string): Promise<CoinStanding[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("coin_standings", { p_season: seasonId });
  return ((data ?? []) as Array<{ user_id: string; display_name: string | null; avatar_emoji: string; avatar_color: string; balance: number; in_play: number; won: number; lost: number }>).map((r) => ({
    userId: r.user_id,
    name: r.display_name ?? "Member",
    emoji: r.avatar_emoji,
    color: r.avatar_color,
    balance: r.balance,
    inPlay: r.in_play,
    won: r.won,
    lost: r.lost,
  }));
}

/** How many picks the member's made per week (for the weekly limit). */
export function picksThisWeek(picks: MyPick[], cards: PickCard[]): number {
  const ids = new Set(cards.map((c) => c.id));
  return picks.filter((p) => ids.has(p.cardId)).length;
}

/** A For You card for the home feed: open picks and coins to play with. */
export async function picksFeedCard(league: LeagueDetail, currency: string, instanceOn: boolean): Promise<FeedCard | null> {
  if (!coinPicksOn(league, instanceOn) || !league.myTeamId) return null;
  await syncPicks(league);
  const supabase = await createClient();
  const [{ data: open }, balance] = await Promise.all([
    supabase.from("pick_cards").select("id").eq("season_id", league.seasonId).eq("status", "open").gt("locks_at", new Date().toISOString()),
    myWallet(league.seasonId),
  ]);
  const ids = (open ?? []).map((c) => c.id as string);
  if (ids.length === 0 || balance === null) return null;
  const { count } = await supabase.from("coin_picks").select("id", { count: "exact", head: true }).in("card_id", ids);
  const left = ids.length - (count ?? 0);
  if (left <= 0) return null;
  return {
    key: `${league.id}-picks`,
    kicker: league.name,
    big: String(left),
    title: left === 1 ? picksCopy.homeOne : fill(picksCopy.home, { n: String(left) }),
    sub: fill(picksCopy.homeSub, { balance: String(balance), currency }),
    tone: "accent",
    href: `/leagues/${league.id}/picks`,
  };
}
