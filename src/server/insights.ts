import "server-only";
import { cache } from "react";
import { fill } from "@/copy/en";
import { insightsCopy } from "@/copy/insights";
import {
  allPlayRecords,
  formatChance,
  auraRankings,
  coachRatings,
  luckRows,
  playoffChances,
  remainingSchedule,
  teamWeeks,
  weeklyAwards,
  type AuraRow,
  type CoachRow,
  type LuckRow,
  type PlayoffChance,
  type Record3,
  type RemainingSchedule,
  type TeamWeek,
  type WeeklyAwards,
} from "@/domain/insights";
import { boomBustLines, heat, matchupGrade, type Heat, type MatchupGrade, type Vibes } from "@/domain/insights/player";
import { flavorForReception, type RankFlavor } from "@/domain/rankings";
import type { Position } from "@/domain/settings/schema";
import { computeStandings, type MatchupResult, type StandingRow } from "@/domain/standings";
import { createClient } from "@/lib/supabase/server";
import { supabaseWeekReader } from "@/server/jobs/supabase-store";
import type { LeagueDetail } from "@/server/leagues";
import type { TradeRow } from "@/server/transactions";
import { gradeTrade, type TradeGrade } from "@/domain/insights/trade";
import { fantasyPoints, type StatLine } from "@/domain/scoring/engine";
import type { WeekView } from "@/server/matchups";
import { lineupCheckup, needsAttention } from "@/domain/lineup/checkup";

export interface LeagueInsights {
  /** Final regular-season weeks so far. */
  finalWeeks: number;
  regularSeasonOver: boolean;
  standings: StandingRow[];
  weeks: TeamWeek[];
  allPlay: Map<string, Record3>;
  luck: LuckRow[];
  coach: CoachRow[];
  aura: AuraRow[];
  playoffs: PlayoffChance[];
  schedule: RemainingSchedule[];
  /** Awards for the latest final week (null before week one is final). */
  awards: WeeklyAwards | null;
}

/** A stable seed per season, so simulated chances don't change on reload. */
export function seasonSeed(seasonId: string): number {
  return [...seasonId].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
}

/** Everything the stats tab and the home feed show for one league. */
export const getLeagueInsights = cache(async (league: LeagueDetail): Promise<LeagueInsights> => {
  const supabase = await createClient();
  const reader = supabaseWeekReader(supabase);
  const [matchups, scores] = await Promise.all([
    reader.listMatchups(league.seasonId),
    supabase.from("team_week_scores").select("team_id, week, optimal_points").eq("season_id", league.seasonId).eq("is_final", true),
  ]);
  const results: MatchupResult[] = matchups
    .filter((m) => m.kind === "regular")
    .map((m) => ({ week: m.week, home: m.homeTeamId, away: m.awayTeamId, homePoints: m.homePoints, awayPoints: m.awayPoints, final: m.isFinal }));
  const optimal = new Map((scores.data ?? []).map((s) => [`${s.team_id}|${s.week}`, Number(s.optimal_points)]));
  const teamIds = league.teams.map((t) => t.id);
  const seed = seasonSeed(league.seasonId);

  const weeks = teamWeeks(results, optimal);
  const standings = computeStandings(teamIds, results, league.settings.schedule.tiebreakers, seed);
  const allPlay = allPlayRecords(weeks);
  const finalWeeks = new Set(weeks.map((w) => w.week)).size;
  const lastFinal = Math.max(0, ...weeks.map((w) => w.week));
  const regularSeasonOver = results.length > 0 && results.every((r) => r.final);

  return {
    finalWeeks,
    regularSeasonOver,
    standings,
    weeks,
    allPlay,
    luck: luckRows(standings, allPlay),
    coach: coachRatings(weeks),
    aura: auraRankings(weeks),
    playoffs:
      results.length > 0 && finalWeeks > 0
        ? playoffChances({ teamIds, results, playoffTeams: league.settings.schedule.playoffTeams, tiebreakers: league.settings.schedule.tiebreakers, seed })
        : [],
    schedule: remainingSchedule(results),
    awards: lastFinal > 0 ? weeklyAwards(weeks, lastFinal) : null,
  };
});

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export interface RowInsight {
  heat: Heat;
  /** This week's opponent and how soft it is for the position. */
  opponent: string | null;
  grade: MatchupGrade | null;
  /** The player's team has no game this week. */
  bye: boolean;
}

/** Opponent per NFL team for one week (teams on bye are absent). */
async function weekOpponents(season: number, week: number): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { data } = await supabase.from("nfl_games").select("home_team, away_team").eq("season", season).eq("week", week);
  const out = new Map<string, string>();
  for (const g of data ?? []) {
    out.set(g.home_team as string, g.away_team as string);
    out.set(g.away_team as string, g.home_team as string);
  }
  return out;
}

async function defenseRankMap(season: number, flavor: RankFlavor): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data } = await supabase.from("defense_ranks").select("position, defense, rank").eq("season", season).eq("flavor", flavor);
  return new Map((data ?? []).map((d) => [`${d.position}|${d.defense}`, d.rank as number]));
}

/** Heat, matchup grade and bye for a page of list rows: three small queries. */
export async function rowInsights(
  players: Array<{ id: string; position: Position; team: string | null }>,
  season: number,
  week: number | null,
  flavor: RankFlavor = "ppr",
): Promise<Map<string, RowInsight>> {
  if (players.length === 0) return new Map();
  const supabase = await createClient();
  const [ranks, opponents, defenses] = await Promise.all([
    supabase.from("player_ranks").select("player_id, vibes").eq("season", season).eq("flavor", flavor).in("player_id", players.map((p) => p.id)),
    week ? weekOpponents(season, week) : Promise.resolve(new Map<string, string>()),
    week ? defenseRankMap(season, flavor) : Promise.resolve(new Map<string, number>()),
  ]);
  const vibesOf = new Map((ranks.data ?? []).map((r) => [r.player_id as string, r.vibes as Vibes | null]));
  const teamsPlaying = opponents.size > 0;
  return new Map(
    players.map((p) => {
      const opponent = p.team ? (opponents.get(p.team) ?? null) : null;
      const rank = opponent ? defenses.get(`${p.position}|${opponent}`) : undefined;
      return [
        p.id,
        {
          heat: heat(vibesOf.get(p.id) ?? null).heat,
          opponent,
          grade: rank ? matchupGrade(rank) : null,
          bye: teamsPlaying && !!p.team && !opponent,
        },
      ];
    }),
  );
}

export interface PlayerInsights {
  rank: { overall: number; posRank: number } | null;
  vibes: Vibes | null;
  heat: { heat: Heat; delta: number };
  lines: { boom: number; bust: number };
  matchup: { opponent: string; rank: number; ppg: number; grade: MatchupGrade } | null;
  buzz: { leagues: number; rostered: number; started: number; adds: number; drops: number } | null;
}

/** Everything the player card's Vibes section shows (PPR on the global card). */
export async function playerInsights(
  player: { id: string; position: Position },
  season: number,
  nextOpponent: string | null,
  flavor: RankFlavor = "ppr",
): Promise<PlayerInsights> {
  const supabase = await createClient();
  const [rank, defense, buzz] = await Promise.all([
    supabase.from("player_ranks").select("overall, pos_rank, vibes").eq("season", season).eq("flavor", flavor).eq("player_id", player.id).maybeSingle(),
    nextOpponent
      ? supabase.from("defense_ranks").select("rank, ppg").eq("season", season).eq("flavor", flavor).eq("position", player.position).eq("defense", nextOpponent).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.rpc("player_buzz", { p_season: season, p_ids: [player.id] }),
  ]);
  const v = (rank.data?.vibes as Vibes | null) ?? null;
  const b = (buzz.data as Array<{ leagues: number; rostered: number | string; started: number | string; adds: number; drops: number }> | null)?.[0];
  const d = defense.data as { rank: number; ppg: number | string } | null;
  return {
    rank: rank.data ? { overall: rank.data.overall as number, posRank: rank.data.pos_rank as number } : null,
    vibes: v,
    heat: heat(v),
    lines: boomBustLines(player.position, flavor),
    matchup: d && nextOpponent ? { opponent: nextOpponent, rank: d.rank, ppg: Number(d.ppg), grade: matchupGrade(d.rank) } : null,
    buzz: b && b.leagues > 0 ? { leagues: b.leagues, rostered: Number(b.rostered), started: Number(b.started), adds: b.adds, drops: b.drops } : null,
  };
}

// ---------------------------------------------------------------------------
// The home "For you" feed
// ---------------------------------------------------------------------------

export interface FeedCard {
  key: string;
  kicker: string;
  /** A big number or short word, e.g. "62%" or "#3". */
  big?: string;
  title: string;
  sub?: string;
  tone: "accent" | "hot" | "cold" | "gold" | "muted";
  href: string;
  /** A face or logo to show on the card. */
  media?: FeedMedia;
}

export type FeedMedia =
  | { kind: "player"; id: string; name: string; team: string | null; position?: string }
  | { kind: "fantasy"; emoji: string; color: string; name: string };

/** Insight cards about my team in one league, most interesting first. */
export async function forYouFeed(league: LeagueDetail): Promise<FeedCard[]> {
  const mine = league.myTeamId;
  if (!mine) return [];
  const ins = await getLeagueInsights(league);
  const f = insightsCopy.forYou;
  const stats = `/leagues/${league.id}/stats`;
  const cards: FeedCard[] = [];
  const kicker = league.name;

  const chance = ins.playoffs.find((p) => p.teamId === mine);
  if (chance) {
    cards.push({
      key: `${league.id}-playoffs`,
      kicker,
      big: formatChance(chance),
      title: chance.status === "in" ? f.playoffsIn : chance.status === "out" ? f.playoffsOut : fill(f.playoffs, { chance: formatChance(chance) }),
      sub: fill(f.playoffsSub, { league: league.name }),
      tone: chance.status === "out" || chance.chance < 0.25 ? "hot" : "accent",
      href: stats,
    });
  }

  const aura = ins.aura.find((a) => a.teamId === mine);
  if (aura) {
    cards.push({
      key: `${league.id}-aura`,
      kicker,
      big: String(aura.aura),
      title: fill(f.aura, { rank: String(aura.rank) }),
      sub: aura.move ? fill(aura.move > 0 ? f.auraUp : f.auraDown, { n: String(Math.abs(aura.move)) }) : f.auraSame,
      tone: aura.rank <= 3 ? "accent" : "muted",
      href: stats,
    });
  }

  const luck = ins.luck.find((l) => l.teamId === mine);
  const ap = ins.allPlay.get(mine);
  if (luck?.label && ap) {
    const apText = `${ap.wins}-${ap.losses}${ap.ties ? `-${ap.ties}` : ""}`;
    cards.push({
      key: `${league.id}-luck`,
      kicker,
      big: luck.label === "fraud" ? insightsCopy.luck.fraud : insightsCopy.luck.robbed,
      title: luck.label === "fraud" ? f.fraud : f.robbed,
      sub: fill(luck.label === "fraud" ? f.fraudSub : f.robbedSub, { ap: apText }),
      tone: luck.label === "fraud" ? "hot" : "cold",
      href: stats,
    });
  }

  if (ins.awards) {
    const week = ins.awards.week;
    const lastWeek = ins.weeks.find((w) => w.teamId === mine && w.week === week);
    const won = [
      ins.awards.mvp?.teamId === mine && insightsCopy.awards.mvp,
      ins.awards.robbed?.teamId === mine && insightsCopy.awards.robbed,
      ins.awards.benchwarmer?.teamId === mine && insightsCopy.awards.benchwarmer,
      ins.awards.biggestL?.teamId === mine && insightsCopy.awards.biggestL,
    ].filter(Boolean) as string[];
    if (won.length) {
      cards.push({ key: `${league.id}-award`, kicker, big: "🏆", title: fill(f.award, { award: won[0] }), sub: fill(insightsCopy.awards.title, { week: String(week) }), tone: "gold", href: stats });
    }
    if (lastWeek) {
      const left = Math.round((lastWeek.optimal - lastWeek.points) * 10) / 10;
      if (left < 0.05) {
        cards.push({ key: `${league.id}-perfect`, kicker, big: "100%", title: fill(f.perfect, { week: String(week) }), sub: f.perfectSub, tone: "accent", href: stats });
      } else if (left >= 8) {
        cards.push({
          key: `${league.id}-bench`,
          kicker,
          big: left.toFixed(1),
          title: fill(f.bench, { points: left.toFixed(1) }),
          sub: fill(f.benchSub, { week: String(week), rating: `${Math.round((lastWeek.points / lastWeek.optimal) * 100)}%` }),
          tone: "hot",
          href: `/leagues/${league.id}/lineup`,
        });
      }
    }
  }

  cards.push(...(await heatCards(league, mine)));
  return cards;
}

/** My hottest and coldest rostered players. */
async function heatCards(league: LeagueDetail, teamId: string): Promise<FeedCard[]> {
  const supabase = await createClient();
  const { data: roster } = await supabase.from("roster_entries").select("player_id").eq("team_id", teamId);
  const ids = (roster ?? []).map((r) => r.player_id as string);
  if (ids.length === 0) return [];
  const flavor = flavorForReception(league.settings.scoring.points.rec);
  const [{ data: ranks }, { data: names }] = await Promise.all([
    supabase.from("player_ranks").select("player_id, vibes").eq("season", league.season).eq("flavor", flavor).in("player_id", ids),
    supabase.from("nfl_players").select("id, full_name, team, position").in("id", ids),
  ]);
  const info = new Map((names ?? []).map((n) => [n.id as string, n as { id: string; full_name: string; team: string | null; position: string }]));
  const name = new Map([...info].map(([id, n]) => [id, n.full_name]));
  const scored = (ranks ?? [])
    .map((r) => ({ id: r.player_id as string, v: r.vibes as Vibes | null, h: heat(r.vibes as Vibes | null) }))
    .filter((x) => x.h.heat && x.v);
  const hot = scored.filter((x) => x.h.heat === "hot").sort((a, b) => b.h.delta - a.h.delta)[0];
  const cold = scored.filter((x) => x.h.heat === "cold").sort((a, b) => a.h.delta - b.h.delta)[0];
  const f = insightsCopy.forYou;
  const out: FeedCard[] = [];
  for (const [x, kind] of [
    [hot, "hot"],
    [cold, "cold"],
  ] as const) {
    if (!x || !x.v) continue;
    out.push({
      key: `${league.id}-${kind}-${x.id}`,
      kicker: league.name,
      big: kind === "hot" ? "🔥" : "🧊",
      title: fill(kind === "hot" ? f.hot : f.cold, { player: name.get(x.id) ?? "?" }),
      sub: fill(kind === "hot" ? f.hotSub : f.coldSub, { last3: x.v.last3.toFixed(1), pct: `${Math.round(Math.abs(x.h.delta) * 100)}%` }),
      tone: kind,
      href: `/players/${x.id}`,
      media: { kind: "player", id: x.id, name: name.get(x.id) ?? "?", team: info.get(x.id)?.team ?? null, position: info.get(x.id)?.position },
    });
  }
  return out;
}

/** "Your lineup needs you": a starter on bye or out, an empty slot, or points left on the table. */
export function checkupCard(league: LeagueDetail, view: WeekView): FeedCard | null {
  const mine = league.myTeamId ? view.scores.teams.get(league.myTeamId) : undefined;
  if (!mine || view.week < view.currentWeek || league.phase === "complete") return null;
  const players = mine.players.flatMap((p) => {
    const info = view.players.get(p.playerId);
    return info ? [{ ...p, name: info.name, position: info.position, injuryStatus: info.injuryStatus, locked: view.locked.has(p.playerId) }] : [];
  });
  const c = lineupCheckup(players, league.settings.roster.slots);
  if (!needsAttention(c)) return null;
  const f = insightsCopy.checkup;
  const out = c.problems.filter((p) => p.reason !== "doubtful").length;
  return {
    key: `${league.id}-checkup`,
    kicker: league.name,
    big: out ? String(out) : c.gain >= 3 ? `+${c.gain.toFixed(1)}` : "!",
    title: out ? (out === 1 ? f.cookedOne : fill(f.cooked, { n: String(out) })) : f.feedTitle,
    sub: fill(f.feedSub, { league: league.name, week: String(view.week) }),
    tone: "hot",
    href: `/leagues/${league.id}/lineup`,
  };
}

// ---------------------------------------------------------------------------
// Trade grades and receipts
// ---------------------------------------------------------------------------

export interface TradeReceipt {
  /** Grade per team id, from rest-of-season value today. */
  grades: Record<string, TradeGrade>;
  /** Points each team's incoming players have scored since the trade (league scoring). */
  since: Record<string, number>;
  /** First full week after the trade (null if none played yet). */
  fromWeek: number | null;
}

/** Grades and "since the trade" points for completed trades. */
export async function tradeReceipts(league: LeagueDetail, trades: TradeRow[]): Promise<Map<string, TradeReceipt>> {
  const done = trades.filter((t) => t.status === "completed");
  const out = new Map<string, TradeReceipt>();
  if (done.length === 0) return out;
  const supabase = await createClient();
  const ids = [...new Set(done.flatMap((t) => t.items.map((i) => i.playerId)))];
  const flavor = flavorForReception(league.settings.scoring.points.rec);
  const [{ data: ranks }, { data: games }, { data: stats }] = await Promise.all([
    supabase.from("player_ranks").select("player_id, value").eq("season", league.season).eq("flavor", flavor).in("player_id", ids),
    supabase.from("nfl_games").select("week, kickoff").eq("season", league.season),
    supabase.from("player_game_stats").select("player_id, week, stats").eq("season", league.season).in("player_id", ids),
  ]);
  const value = new Map((ranks ?? []).map((r) => [r.player_id as string, Number(r.value)]));
  const position = new Map(done.flatMap((t) => t.items.map((i) => [i.playerId, i.position] as const)));
  // Week starts: the earliest kickoff of each week.
  const weekStart = new Map<number, number>();
  for (const g of games ?? []) weekStart.set(g.week, Math.min(weekStart.get(g.week) ?? Infinity, Date.parse(g.kickoff)));
  const firstWeekAfter = (iso: string) => {
    const at = Date.parse(iso);
    const later = [...weekStart].filter(([, start]) => start > at).map(([w]) => w);
    return later.length ? Math.min(...later) : null;
  };
  for (const t of done) {
    const fromWeek = t.processedAt ? firstWeekAfter(t.processedAt) : null;
    const gets = (from: string) => t.items.filter((i) => i.fromTeamId === from).map((i) => i.playerId);
    const a = gets(t.receiverTeamId);
    const b = gets(t.proposerTeamId);
    const g = gradeTrade(a.map((id) => value.get(id) ?? 0), b.map((id) => value.get(id) ?? 0));
    const pointsSince = (players: string[]) =>
      fromWeek === null
        ? 0
        : Math.round(
            (stats ?? [])
              .filter((s) => players.includes(s.player_id as string) && (s.week as number) >= fromWeek)
              .reduce((n, s) => n + fantasyPoints(s.stats as StatLine, league.settings.scoring, position.get(s.player_id as string) ?? "WR"), 0) * 10,
          ) / 10;
    out.set(t.id, {
      grades: { [t.proposerTeamId]: g.a, [t.receiverTeamId]: g.b },
      since: { [t.proposerTeamId]: pointsSince(a), [t.receiverTeamId]: pointsSince(b) },
      fromWeek,
    });
  }
  return out;
}

export type AwardTone = "gold" | "cold" | "accent" | "bad" | "hot";

/** The week's awards as labeled one-liners, for the Stats page and the share image. */
export function awardLines(league: Pick<LeagueDetail, "teams">, awards: WeeklyAwards): Array<{ label: string; tone: AwardTone; line: string }> {
  const name = (id: string) => league.teams.find((t) => t.id === id)?.name ?? "?";
  const a = insightsCopy.awards;
  const items: Array<{ label: string; tone: AwardTone; line: string } | null> = [
    awards.mvp && { label: a.mvp, tone: "gold", line: fill(a.mvpLine, { team: name(awards.mvp.teamId), points: awards.mvp.points.toFixed(1) }) },
    awards.robbed && { label: a.robbed, tone: "cold", line: fill(a.robbedLine, { team: name(awards.robbed.teamId), points: awards.robbed.points.toFixed(1) }) },
    awards.nailBiter && {
      label: a.nailBiter,
      tone: "accent",
      line: fill(a.nailBiterLine, { winner: name(awards.nailBiter.winner), loser: name(awards.nailBiter.loser), points: awards.nailBiter.margin.toFixed(1) }),
    },
    awards.biggestL && {
      label: a.biggestL,
      tone: "bad",
      line: fill(a.biggestLLine, { team: name(awards.biggestL.teamId), by: name(awards.biggestL.by), points: awards.biggestL.margin.toFixed(1) }),
    },
    awards.benchwarmer && { label: a.benchwarmer, tone: "hot", line: fill(a.benchLine, { team: name(awards.benchwarmer.teamId), points: awards.benchwarmer.left.toFixed(1) }) },
  ];
  return items.filter((x): x is { label: string; tone: AwardTone; line: string } => x !== null);
}
