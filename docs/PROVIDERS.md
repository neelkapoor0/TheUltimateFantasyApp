# NFL data providers

The app gets NFL data through a small provider interface, so you can switch sources without touching the rest of the code. **This repository never contains provider data**: each instance downloads data itself, under each provider's terms.

## Defaults (free)

| Data | Source | Notes |
| --- | --- | --- |
| Players, teams, positions, injury status | [Sleeper public API](https://docs.sleeper.com/) | No key needed. Read-only. Stay under 1,000 requests per minute; the full player list is fetched at most once a day. |
| Schedule, scores, weekly stats, history | [nflverse](https://github.com/nflverse/nflverse-data) | Free data releases on GitHub. Final scores appear within minutes of each game ending; player stats update nightly (roughly 3–5 AM ET). The nflverse code is MIT licensed; the data belongs to its respective owners. |

What this means on game day: you see which games have kicked off and final scores as games end, and fantasy totals show projections until the box scores land. Actual fantasy points become final overnight, and matchups settle the next morning. For true live scoring, use the optional paid provider below.

## Optional paid upgrade

| Data | Source | Cost |
| --- | --- | --- |
| Live in-game player stats and projections | [Tank01 NFL on RapidAPI](https://rapidapi.com/tank01/api/tank01-nfl-live-in-game-real-time-statistics-nfl) | Free test tier; about $10–25/month for live polling during the season |

Set `STATS_PROVIDER=tank01` and `TANK01_API_KEY` to enable it (adapter arrives in milestone 6).

## Not used, on purpose

Unofficial endpoints from ESPN or undocumented Sleeper stat endpoints. They can change without notice, and ESPN's terms don't allow this use.

## Player photos and team logos

Headshots come from Sleeper's image CDN (keyed by the Sleeper player id we already store) and NFL logos from Sleeper's CDN, with ESPN's logo CDN as a backup. The server fetches each image once, caches it, and serves it from `/img/player/<id>` and `/img/team/<abbr>`. Missing photos get a drawn badge (initials on the team color). Only digit ids and real team codes are fetched, so the route can't be used as an open proxy.

## No betting data

nflverse's schedule file also has betting columns (moneylines, spreads, totals). The importer reads a fixed list of schedule and score columns and never stores anything else. A test checks this. Projections and any "underdog" bonus in coin picks come only from our own model.

## How stats map

| Our stat | From nflverse |
| --- | --- |
| Return TD | `special_teams_tds` (kickoff and punt returns aren't split in free data, so they share one scoring setting) |
| Fumble lost | `fumbles_lost_total` |
| FG 0–39 / 40–49 / 50–59 / 60+ | `fg_made_0_19 + 20_29 + 30_39`, `fg_made_40_49`, `fg_made_50_59`, `fg_made_60_` |
| D/ST points allowed | the opponent's final score |
| D/ST yards allowed | the opponent's passing yards minus sack yards, plus rushing yards |
| D/ST TD | defensive TDs plus kick and punt return TDs |
| D/ST blocked kick | blocked punts, field goals and extra points |

Team abbreviations follow Sleeper (for example the Rams are `LAR`); `src/providers/teams.ts` maps other spellings.

## Offline and test data

`STATS_PROVIDER=fixture` swaps in a synthetic league of made-up players with seeded random stats. It needs no network, and it's what the tests and the demo seed use.

## Adding a provider

Implement `PlayerSource`, `ScheduleSource` or `StatsSource` from `src/providers/types.ts`, map the provider's stat names to our stat keys, and register it in `src/providers/index.ts`. The scoring engine only ever sees our stat keys.
