import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { insightsCopy as c } from "@/copy/insights";
import { formatChance, streakTag } from "@/domain/insights";
import { cn } from "@/lib/cn";
import { requireOnboardedUser } from "@/server/auth";
import { getLeagueInsights } from "@/server/insights";
import { getLeague, type LeagueDetail } from "@/server/leagues";
import { BroadcastTitle } from "@/components/broadcast/broadcast-title";
import { Meter, StatSection } from "@/components/insights/stat-section";
import { TeamLogo } from "@/components/leagues/team-logo";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/tag";
import { ShareButton } from "@/components/social/share-button";

export const metadata: Metadata = { title: "Stats" };

export default function StatsPage({ params }: PageProps<"/leagues/[leagueId]/stats">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Stats params={params} />
    </Suspense>
  );
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const record = (r: { wins: number; losses: number; ties: number }) => `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;

async function Stats({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const ins = await getLeagueInsights(league);

  if (ins.finalWeeks === 0) {
    return (
      <div className="space-y-4">
        <BroadcastTitle kicker={league.name} title={c.title} />
        <Card>
          <p className="text-muted">{c.notYet}</p>
        </Card>
      </div>
    );
  }

  const standing = new Map(ins.standings.map((s) => [s.teamId, s]));
  const playoffTeams = league.settings.schedule.playoffTeams;
  const sched = new Map(ins.schedule.map((s) => [s.teamId, s]));

  return (
    <div className="space-y-5">
      <BroadcastTitle
        kicker={`${league.name} · ${ins.finalWeeks} wks`}
        title={c.title}
        right={<ShareButton href={`/api/share/${league.id}/aura`} filename="aura-rankings.png" label="Share Aura" />}
      />

      {ins.awards ? <Awards league={league} awards={ins.awards} /> : null}

      <StatSection index={1} title={c.aura.title} hint={c.aura.hint}>
        <ol className="divide-y divide-line">
          {ins.aura.map((r) => {
            const s = standing.get(r.teamId);
            const tag = s ? streakTag(s.streak) : null;
            return (
              <li key={r.teamId} className={cn("grid grid-cols-[2rem_1fr_auto] items-center gap-3 px-4 py-2.5", r.teamId === league.myTeamId && "bg-accent/5")}>
                <span className={cn("score text-2xl", r.rank === 1 ? "text-accent" : "text-faint")}>{r.rank}</span>
                <span className="min-w-0">
                  <TeamName league={league} id={r.teamId} />
                  <span className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                    {s ? <span className="tabular-nums">{record(s)}</span> : null}
                    <span className="tabular-nums">{r.ppg.toFixed(1)} ppg</span>
                    <Move move={r.move} />
                    {tag ? <Tag tone={tag === "heater" ? "hot" : "cold"}>{c.streak[tag]}</Tag> : null}
                  </span>
                </span>
                <span className="text-right">
                  <span className="score block text-3xl leading-none">{r.aura}</span>
                  <span className="chyron text-faint">{c.aura.col}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </StatSection>

      {ins.playoffs.length > 0 ? (
        <StatSection index={2} title={c.playoffs.title} hint={ins.regularSeasonOver ? c.playoffs.hintFinal : fill(c.playoffs.hint, { sims: "3,000" })}>
          <ol className="divide-y divide-line">
            {ins.playoffs.map((p, i) => {
              const s = sched.get(p.teamId);
              return (
                <li
                  key={p.teamId}
                  className={cn(
                    "space-y-1.5 px-4 py-2.5",
                    isMine(league, p.teamId) && "bg-accent/5",
                    i === playoffTeams - 1 && "border-b-2 border-b-accent",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <TeamName league={league} id={p.teamId} />
                      {s && s.label !== "neutral" ? <Tag tone={s.label === "easy" ? "good" : "bad"}>{c.schedule[s.label]}</Tag> : null}
                    </span>
                    <span className={cn("score text-2xl", p.status === "in" || p.chance >= 0.5 ? "text-accent" : p.status === "out" ? "text-faint" : "")}>{formatChance(p)}</span>
                  </div>
                  <Meter value={p.chance} tone={p.chance >= 0.5 ? "accent" : "muted"} />
                </li>
              );
            })}
          </ol>
          <p className="px-4 py-2 text-[11px] text-faint">{fill(c.playoffs.line, { n: String(playoffTeams) })}</p>
        </StatSection>
      ) : null}

      <StatSection index={3} title={c.luck.title} hint={c.luck.hint}>
        <table className="w-full text-sm">
          <thead>
            <tr className="chyron border-b border-line text-left text-faint">
              <th className="px-4 py-2 font-normal">Team</th>
              <th className="px-2 py-2 text-right font-normal">W-L</th>
              <th className="px-2 py-2 text-right font-normal">{c.luck.allPlay}</th>
              <th className="px-4 py-2 text-right font-normal">+/-</th>
            </tr>
          </thead>
          <tbody>
            {ins.luck.map((l) => {
              const s = standing.get(l.teamId)!;
              const ap = ins.allPlay.get(l.teamId);
              return (
                <tr key={l.teamId} className={cn("border-b border-line last:border-0", isMine(league, l.teamId) && "bg-accent/5")}>
                  <td className="px-4 py-2.5">
                    <span className="flex min-w-0 flex-col gap-1">
                      <TeamName league={league} id={l.teamId} />
                      {l.label ? (
                        <span>
                          <Tag tone={l.label === "fraud" ? "hot" : "cold"}>{l.label === "fraud" ? c.luck.fraud : c.luck.robbed}</Tag>
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">{record(s)}</td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-muted">{ap ? record(ap) : "–"}</td>
                  <td className={cn("score px-4 py-2.5 text-right text-lg", l.extraWins > 0.5 ? "text-hot" : l.extraWins < -0.5 ? "text-cold" : "text-muted")}>
                    {l.extraWins > 0 ? "+" : ""}
                    {l.extraWins.toFixed(1)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </StatSection>

      <StatSection index={4} title={c.coach.title} hint={c.coach.hint}>
        <ol className="divide-y divide-line">
          {ins.coach.map((row) => (
            <li key={row.teamId} className={cn("space-y-1.5 px-4 py-2.5", isMine(league, row.teamId) && "bg-accent/5")}>
              <div className="flex items-center justify-between gap-3">
                <TeamName league={league} id={row.teamId} />
                <span className="score text-2xl">{pct(row.rating)}</span>
              </div>
              <Meter value={(row.rating - 0.5) / 0.5} tone={row.rating >= 0.9 ? "accent" : row.rating < 0.8 ? "hot" : "muted"} />
              <p className="text-[11px] text-muted">
                <span className="tabular-nums">{row.leftOnBench.toFixed(1)}</span> {c.coach.left} · <span className="tabular-nums">{row.perfectWeeks}</span> {row.perfectWeeks === 1 ? c.coach.perfectOne : c.coach.perfect}
              </p>
            </li>
          ))}
        </ol>
      </StatSection>
    </div>
  );
}

const isMine = (league: LeagueDetail, id: string) => id === league.myTeamId;

function TeamName({ league, id }: { league: LeagueDetail; id: string }) {
  const team = league.teams.find((t) => t.id === id);
  if (!team) return null;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <TeamLogo emoji={team.logo_emoji} color={team.logo_color} size={24} label={team.name} />
      <span className={cn("truncate font-semibold", id === league.myTeamId && "text-accent")}>{team.name}</span>
    </span>
  );
}

function Move({ move }: { move: number | null }) {
  if (move === null) return null;
  if (move === 0) return <span className="text-faint">–</span>;
  return <span className={cn("font-mono font-bold", move > 0 ? "text-success" : "text-danger")}>{move > 0 ? `▲${move}` : `▼${-move}`}</span>;
}

function Awards({ league, awards }: { league: LeagueDetail; awards: NonNullable<Awaited<ReturnType<typeof getLeagueInsights>>["awards"]> }) {
  const name = (id: string) => league.teams.find((t) => t.id === id)?.name ?? "?";
  const a = c.awards;
  const items = [
    awards.mvp && { label: a.mvp, tone: "gold" as const, line: fill(a.mvpLine, { team: name(awards.mvp.teamId), points: awards.mvp.points.toFixed(1) }) },
    awards.robbed && { label: a.robbed, tone: "cold" as const, line: fill(a.robbedLine, { team: name(awards.robbed.teamId), points: awards.robbed.points.toFixed(1) }) },
    awards.nailBiter && {
      label: a.nailBiter,
      tone: "accent" as const,
      line: fill(a.nailBiterLine, { winner: name(awards.nailBiter.winner), loser: name(awards.nailBiter.loser), points: awards.nailBiter.margin.toFixed(1) }),
    },
    awards.biggestL && {
      label: a.biggestL,
      tone: "bad" as const,
      line: fill(a.biggestLLine, { team: name(awards.biggestL.teamId), by: name(awards.biggestL.by), points: awards.biggestL.margin.toFixed(1) }),
    },
    awards.benchwarmer && { label: a.benchwarmer, tone: "hot" as const, line: fill(a.benchLine, { team: name(awards.benchwarmer.teamId), points: awards.benchwarmer.left.toFixed(1) }) },
  ].filter(Boolean) as Array<{ label: string; tone: "gold" | "cold" | "accent" | "bad" | "hot"; line: string }>;

  return (
    <section className="relative overflow-hidden rounded-sm border-2 border-accent bg-surface">
      <div aria-hidden className="stripes-accent absolute inset-0 opacity-40" />
      <div className="relative px-4 py-4">
        <h2 className="headline text-3xl">{fill(a.title, { week: String(awards.week) })}</h2>
        <ul className="no-scrollbar -mx-4 mt-3 flex snap-x gap-2 overflow-x-auto px-4">
          {items.map((it) => (
            <li key={it.label} className="w-56 shrink-0 snap-start space-y-2 rounded-sm border border-line bg-bg p-3">
              <Tag tone={it.tone}>{it.label}</Tag>
              <p className="text-sm leading-snug">{it.line}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
