import { fill } from "@/copy/en";
import { playerCopy } from "@/copy/players";
import { fantasyPoints } from "@/domain/scoring/engine";
import { defaultScoring } from "@/domain/settings/defaults";
import type { ScoringSettings } from "@/domain/settings/schema";
import { posRankLabel } from "@/domain/rankings";
import type { BrowseRow, PlayerSort } from "@/server/players";

const PPR = defaultScoring("ppr");

/** The number a row shows, given the sort. */
export function rowNumbers(p: BrowseRow, sort: PlayerSort, scoring: ScoringSettings = PPR, { showTeam = true, bye = false }: { showTeam?: boolean; bye?: boolean } = {}) {
  const avg = p.games ? p.ppr_points / p.games : 0;
  const last = p.last_stats && p.last_week ? fantasyPoints(p.last_stats, scoring, p.position) : null;
  // Stored points are PPR; other scoring recomputes from the stat line.
  const proj = p.proj_stats ? fantasyPoints(p.proj_stats, scoring, p.position) : scoring === PPR ? p.proj_points : null;
  const detail = [posRankLabel(p.position, p.pos_rank), showTeam ? (p.team ?? playerCopy.freeAgent) : null, last !== null ? fill(playerCopy.lastGame, { pts: last.toFixed(1), week: String(p.last_week) }) : playerCopy.noGamesYet].filter(Boolean).join(" · ");
  if (sort === "points") {
    return { value: p.ppr_points.toFixed(1), label: playerCopy.season, sub: p.games ? fill(playerCopy.perGame, { avg: avg.toFixed(1) }) : null, detail };
  }
  return {
    value: bye ? "BYE" : proj !== null ? proj.toFixed(1) : "–",
    label: playerCopy.projected,
    sub: p.games ? `${p.ppr_points.toFixed(0)} ${playerCopy.season.toLowerCase()}` : null,
    detail,
  };
}

