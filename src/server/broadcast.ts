import { matchupLine, moveLine } from "@/features/commentary";
import type { StandingRow } from "@/domain/standings";
import type { StoredMatchup } from "@/server/jobs/store";
import type { LeagueDetail } from "@/server/leagues";
import type { MoveRow } from "@/server/transactions";
import { matchupScore, type MatchupStatus, type WeekView } from "@/server/matchups";
import type { BugTeam } from "@/components/broadcast/score-bug";
import type { TickerItem } from "@/components/broadcast/ticker";

/** "7-5" or "7-5-1" per team. */
export function recordMap(rows: StandingRow[]): Map<string, string> {
  return new Map(rows.map((r) => [r.teamId, `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`]));
}

export interface Bug {
  id: string;
  status: MatchupStatus;
  home: BugTeam;
  away: BugTeam | null;
  line: string;
  mine: boolean;
  /** Whether my team won this (final) matchup. */
  iWon: boolean;
}

/** Score bug props and a booth line for one matchup. */
export function bugFor(league: LeagueDetail, view: WeekView, m: StoredMatchup, records?: Map<string, string>): Bug {
  const score = matchupScore(view, m);
  const team = (id: string, side: { points: number; projected: number }): BugTeam => {
    const t = league.teams.find((x) => x.id === id)!;
    return { name: t.name, emoji: t.logo_emoji, color: t.logo_color, points: side.points, projected: side.projected, record: records?.get(id), mine: id === league.myTeamId };
  };
  const home = team(m.homeTeamId, score.home);
  const away = score.away ? team(score.away.teamId, score.away) : null;
  const line = matchupLine({ id: m.id, status: score.status, home, away });
  const mine = home.mine || !!away?.mine;
  const iWon = score.status === "final" && !!away && (home.mine ? home.points > away.points : away.mine ? away.points > home.points : false);
  return { id: m.id, status: score.status, home, away, line, mine, iWon };
}

/** Ticker items for a set of bugs: "Bison 98.2 · Wolves 87.1 · Final". */
export function tickerItems(bugs: Bug[], prefix?: string): TickerItem[] {
  return bugs
    .filter((b) => b.away)
    .map((b) => ({
      key: b.id,
      tone: b.status === "live" ? "live" : b.status === "final" ? "final" : "news",
      text: `${prefix ? `${prefix}: ` : ""}${b.home.name} ${(b.status === "upcoming" ? b.home.projected : b.home.points).toFixed(1)} · ${b.away!.name} ${(b.status === "upcoming" ? b.away!.projected : b.away!.points).toFixed(1)}${b.status === "final" ? " · Final" : b.status === "upcoming" ? " · Proj" : ""}`,
    }));
}

/** "Patrick Mahomes" → "P. Mahomes"; D/ST names keep the team name. */
export function shortName(name: string): string {
  if (name.endsWith("D/ST")) return name.replace(/^.*\s(\S+\s+D\/ST)$/, "$1");
  const parts = name.split(" ");
  if (parts.length < 2) return name;
  const suffix = /^(Jr\.?|Sr\.?|II|III|IV|V)$/.test(parts.at(-1)!) ? parts.pop()! : "";
  return `${parts[0][0]}. ${parts.slice(1).join(" ")}${suffix ? ` ${suffix}` : ""}`;
}

/** A booth-style sentence for one transaction ("Gridiron Gang scoops up P. Nacua."). */
export function moveSentence(move: MoveRow, teamName: (id: string) => string): string {
  const team = move.teamId ? teamName(move.teamId) : "";
  const added = move.items.find((i) => i.to === move.teamId);
  const dropped = move.items.find((i) => i.from === move.teamId && !i.to);
  const name = (i: { name: string } | undefined) => (i ? shortName(i.name) : "");
  switch (move.kind) {
    case "trade":
      return moveLine("trade", move.id, { a: team, b: move.otherTeamId ? teamName(move.otherTeamId) : "" });
    case "claim":
      return move.coins
        ? moveLine("claim_coins", move.id, { team, player: name(added), coins: String(move.coins) })
        : moveLine("claim", move.id, { team, player: name(added) });
    case "drop":
      return moveLine("drop", move.id, { team, player: name(dropped) });
    default: {
      const line = moveLine("add", move.id, { team, player: name(added ?? move.items[0]) });
      return dropped ? `${line} (${shortName(dropped.name)} out.)` : line;
    }
  }
}

/** Ticker items for recent moves. */
export function moveTickerItems(moves: MoveRow[], teamName: (id: string) => string): TickerItem[] {
  return moves.slice(0, 6).map((m) => ({ key: `move-${m.id}`, text: moveSentence(m, teamName), tone: "news" as const }));
}
