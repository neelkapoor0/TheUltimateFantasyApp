import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { seasonCopy } from "@/copy/season";
import { rosterSize } from "@/domain/settings/schema";
import { createClient } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { commissionerAddPlayer, commissionerDropPlayer } from "@/server/actions/season";
import { getLeague } from "@/server/leagues";
import { searchPlayers, type PlayerRow } from "@/server/players";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ActionButton } from "@/components/leagues/action-form";
import { TeamForm } from "@/components/leagues/team-form";
import { TeamLogo } from "@/components/leagues/team-logo";
import { PlayerLine } from "@/components/season/player-line";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage({ params, searchParams }: PageProps<"/leagues/[leagueId]/teams/[teamId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Team params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Team({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string; teamId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ leagueId, teamId }, query] = await Promise.all([params, searchParams]);
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const team = league.teams.find((t) => t.id === teamId);
  if (!team) notFound();
  const active = league.status === "active";
  // Managers edit their own team; commissioners can tidy up any team.
  const canEdit = active && (team.id === league.myTeamId || league.isAdmin);
  const commish = active && league.isAdmin && league.phase !== "complete";

  const supabase = await createClient();
  const { data } = await supabase
    .from("roster_entries")
    .select("player_id, acquired_via, player:nfl_players(id, full_name, position, team, injury_status)")
    .eq("team_id", team.id);
  type Entry = { player_id: string; player: Pick<PlayerRow, "id" | "full_name" | "position" | "team" | "injury_status"> | null };
  const order = ["QB", "RB", "WR", "TE", "K", "DST"];
  const roster = ((data ?? []) as unknown as Entry[])
    .filter((e) => e.player)
    .sort((a, b) => order.indexOf(a.player!.position) - order.indexOf(b.player!.position) || a.player!.full_name.localeCompare(b.player!.full_name));
  const limit = rosterSize(league.settings.roster.slots) + league.settings.roster.slots.IR;

  const q = typeof query.q === "string" ? query.q.slice(0, 40) : "";
  let results: Array<PlayerRow & { taken: boolean }> = [];
  if (commish && q) {
    const { players } = await searchPlayers({ q });
    const ids = players.slice(0, 15).map((p) => p.id);
    const { data: taken } = ids.length
      ? await supabase.from("roster_entries").select("player_id").eq("season_id", league.seasonId).in("player_id", ids)
      : { data: [] };
    const takenIds = new Set((taken ?? []).map((r) => r.player_id as string));
    results = players.slice(0, 15).map((p) => ({ ...p, taken: takenIds.has(p.id) }));
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <TeamLogo emoji={team.logo_emoji} color={team.logo_color} size={52} label={team.name} />
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-bold">{team.name}</h1>
          <p className="truncate text-sm text-muted">{team.managers.map((m) => m.display_name).join(" & ") || leagueCopy.home.openTeam}</p>
        </div>
      </div>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-lg font-bold">{seasonCopy.roster.title}</h2>
          <span className="text-xs text-muted">{fill(seasonCopy.roster.full, { count: String(roster.length), limit: String(limit) })}</span>
        </div>
        {roster.length === 0 ? (
          <p className="text-sm text-muted">{seasonCopy.lineup.noPlayers}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
            {roster.map((e) => (
              <li key={e.player_id} className="flex items-center gap-3 px-3 py-2.5">
                <PlayerLine
                  id={e.player!.id}
                  name={e.player!.full_name}
                  position={e.player!.position}
                  team={e.player!.team}
                  injuryStatus={e.player!.injury_status}
                  className="flex-1"
                />
                {commish ? (
                  <ActionButton
                    action={commissionerDropPlayer}
                    fields={{ leagueId: league.id, teamId: team.id, playerId: e.player_id }}
                    label={seasonCopy.roster.drop}
                    confirmText={fill(seasonCopy.roster.dropConfirm, { player: e.player!.full_name })}
                    variant="ghost"
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {commish ? (
        <Card className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-faint">{seasonCopy.roster.commishOnly}</p>
            <CardTitle>{seasonCopy.roster.add}</CardTitle>
          </div>
          <form className="flex gap-2" action={`/leagues/${league.id}/teams/${team.id}`}>
            <Input name="q" defaultValue={q} placeholder={seasonCopy.roster.addSearch} aria-label={seasonCopy.roster.addSearch} className="flex-1" />
            <Button type="submit" variant="secondary" size="md">
              {seasonCopy.roster.search}
            </Button>
          </form>
          {q && results.length === 0 ? <p className="text-sm text-muted">{seasonCopy.roster.noResults}</p> : null}
          {results.length > 0 ? (
            <ul className="divide-y divide-line">
              {results.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2">
                  <PlayerLine id={p.id} name={p.full_name} position={p.position} team={p.team} injuryStatus={p.injury_status} className="flex-1" />
                  {p.taken ? (
                    <span className="text-xs text-faint">{seasonCopy.roster.onTeam}</span>
                  ) : (
                    <ActionButton
                      action={commissionerAddPlayer}
                      fields={{ leagueId: league.id, teamId: team.id, playerId: p.id }}
                      label={seasonCopy.roster.add}
                      variant="secondary"
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {canEdit ? (
        <Card className="space-y-5">
          <CardTitle>{leagueCopy.team.title}</CardTitle>
          <TeamForm leagueId={league.id} team={team} />
        </Card>
      ) : null}
    </div>
  );
}
