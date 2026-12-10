import { describe, expect, it } from "vitest";
import { mapNflversePlayers, normalizeName, resolveGsisIds, type NflversePlayer } from "./idmap";
import type { PlayerRecord } from "./types";

function player(id: string, fullName: string, extra: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    id,
    fullName,
    firstName: null,
    lastName: null,
    position: "WR",
    team: "CIN",
    jerseyNumber: null,
    status: null,
    injuryStatus: null,
    injuryBodyPart: null,
    injuryNotes: null,
    age: null,
    yearsExp: null,
    college: null,
    searchRank: null,
    active: true,
    gsisId: null,
    providerIds: { sleeper: id },
    ...extra,
  };
}

function nv(gsisId: string, name: string, extra: Partial<NflversePlayer> = {}): NflversePlayer {
  return { gsisId, name, position: "WR", team: "CIN", espnId: null, lastSeason: 2026, ...extra };
}

const gsisOf = (players: PlayerRecord[]) => Object.fromEntries(players.map((p) => [p.id, p.gsisId]));

describe("normalizeName", () => {
  it("drops suffixes, punctuation and accents", () => {
    expect(normalizeName("Velus Jones Jr.")).toBe("velus jones");
    expect(normalizeName("Amon-Ra St. Brown")).toBe("amon ra st brown");
    expect(normalizeName("Kenneth Walker III")).toBe("kenneth walker");
    expect(normalizeName("D'Andre Swift")).toBe("dandre swift");
    expect(normalizeName("José Ramírez")).toBe("jose ramirez");
  });
});

describe("resolveGsisIds", () => {
  it("keeps the feed's own id, then uses ESPN ids, then names", () => {
    const { players, counts } = resolveGsisIds(
      [
        player("1", "Ja'Marr Chase", { gsisId: "00-1" }),
        player("2", "Tee Higgins", { providerIds: { sleeper: "2", espn: "e2" } }),
        player("3", "Andrei Iosivas"),
      ],
      [nv("00-1", "Ja'Marr Chase"), nv("00-2", "Tee Higgins", { espnId: "e2" }), nv("00-3", "Andrei Iosivas")],
      2026,
    );
    expect(gsisOf(players)).toEqual({ "1": "00-1", "2": "00-2", "3": "00-3" });
    expect(counts).toMatchObject({ sleeper: 1, espn: 1, name: 1, none: 0 });
  });

  it("matches nicknames and position changes by unique team + surname", () => {
    const { players, counts } = resolveGsisIds(
      [player("1", "Mitch Tinsley"), player("2", "Velus Jones Jr.", { team: "SEA" })],
      [nv("00-1", "Mitchell Tinsley"), nv("00-2", "Velus Jones Jr.", { position: "RB", team: "SEA" })],
      2026,
    );
    expect(gsisOf(players)).toEqual({ "1": "00-1", "2": "00-2" });
    expect(counts.surname).toBe(2);
  });

  it("refuses an ambiguous surname on the same team", () => {
    const { players } = resolveGsisIds(
      [player("1", "Mike Williams")],
      [nv("00-1", "Tyler Williams"), nv("00-2", "Jaylen Williams")],
      2026,
    );
    expect(players[0].gsisId).toBeNull();
  });

  it("uses the team to break a tie between two players with the same name", () => {
    const { players } = resolveGsisIds(
      [player("1", "Kyle Williams", { team: "NE" })],
      [nv("00-1", "Kyle Williams", { team: "NE" }), nv("00-2", "Kyle Williams", { team: "BUF" })],
      2026,
    );
    expect(players[0].gsisId).toBe("00-1");
  });

  it("ignores long-retired nflverse players when matching names", () => {
    const { players } = resolveGsisIds([player("1", "Steve Smith", { team: null })], [nv("00-1", "Steve Smith", { lastSeason: 2012 })], 2026);
    expect(players[0].gsisId).toBeNull();
  });

  it("gives a contested id to the more certain, then active, match", () => {
    const { players } = resolveGsisIds(
      [
        player("old", "Matt Colburn", { team: null, providerIds: { sleeper: "old", espn: "e9" } }),
        player("new", "Matt Colburn", { team: null, gsisId: "00-9" }),
        player("a", "Kyle Lane", { team: "NE", active: false }),
        player("b", "Kyle Lane", { team: "NE" }),
      ],
      [nv("00-9", "Matt Colburn", { espnId: "e9", team: null }), nv("00-8", "Kyle Lane", { team: "NE" })],
      2026,
    );
    expect(gsisOf(players)).toMatchObject({ old: null, new: "00-9", a: null, b: "00-8" });
  });

  it("assigns nobody when two claims tie exactly", () => {
    const { players } = resolveGsisIds(
      [player("a", "Sam Lane", { team: "NE" }), player("b", "Sam Lane", { team: "NE" })],
      [nv("00-7", "Sam Lane", { team: "NE" })],
      2026,
    );
    expect(gsisOf(players)).toEqual({ a: null, b: null });
  });

  it("leaves team defenses alone", () => {
    const { players, counts } = resolveGsisIds([player("KC", "Kansas City D/ST", { position: "DST", team: "KC" })], [], 2026);
    expect(players[0].gsisId).toBeNull();
    expect(counts.none).toBe(0);
  });
});

describe("mapNflversePlayers", () => {
  it("normalizes team codes and skips rows without a gsis id", () => {
    const rows = mapNflversePlayers([
      { gsis_id: "00-1", display_name: "A B", position: "WR", latest_team: "LA", espn_id: "5", last_season: "2026" },
      { gsis_id: "", display_name: "No Id", position: "WR", latest_team: "KC", espn_id: "", last_season: "2026" },
    ]);
    expect(rows).toEqual([{ gsisId: "00-1", name: "A B", position: "WR", team: "LAR", espnId: "5", lastSeason: 2026 }]);
  });
});
