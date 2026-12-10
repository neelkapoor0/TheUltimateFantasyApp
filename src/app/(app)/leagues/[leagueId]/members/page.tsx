import { Suspense } from "react";
import type { Metadata } from "next";
import { fill } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import { publicEnv } from "@/lib/env";
import { requireOnboardedUser } from "@/server/auth";
import { getLeague, listInvites, type LeagueDetail, type LeagueMember } from "@/server/leagues";
import { leaveLeague, memberAction, revokeInvite } from "@/server/actions/leagues";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ActionButton } from "@/components/leagues/action-form";
import { InviteLink } from "@/components/leagues/invite-link";
import { AssignTeamForm, NewInviteForm } from "@/components/leagues/member-forms";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Members" };

export default function MembersPage({ params }: PageProps<"/leagues/[leagueId]/members">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Members params={params} />
    </Suspense>
  );
}

async function Members({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const active = league.status === "active";
  const canManage = league.isAdmin && active;
  const invites = canManage ? await listInvites(league.id) : [];
  const teamOptions = league.teams.map((t) => ({ id: t.id, slot: t.slot, name: t.name, open: t.managers.length === 0 }));
  const teamName = (id: string | null) => league.teams.find((t) => t.id === id)?.name ?? leagueCopy.members.noTeam;

  return (
    <div className="space-y-6">
      <ul className="space-y-3">
        {league.members.map((member) => (
          <li key={member.id}>
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-3">
                <Avatar emoji={member.avatar_emoji} color={member.avatar_color} size={44} label={member.display_name ?? ""} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {member.display_name}
                    {member.id === user.id ? <span className="ml-2 text-xs text-faint">({leagueCopy.members.you})</span> : null}
                  </p>
                  <p className="truncate text-sm text-muted">
                    {leagueCopy.roles[member.role]} · {teamName(member.teamId)}
                  </p>
                </div>
              </div>
              {canManage && member.id !== user.id && member.role !== "commissioner" ? (
                <MemberTools league={league} member={member} teams={teamOptions} />
              ) : null}
            </Card>
          </li>
        ))}
      </ul>

      {canManage ? (
        <Card className="space-y-5">
          <CardTitle>{leagueCopy.members.invitesTitle}</CardTitle>
          {invites.length === 0 ? <p className="text-sm text-muted">{leagueCopy.members.invitesEmpty}</p> : null}
          <ul className="space-y-5">
            {invites.map((invite) => (
              <li key={invite.id} className="space-y-2">
                <InviteLink url={`${publicEnv.siteUrl}/invite/${invite.code}`} code={invite.code} leagueName={league.name} />
                <div className="flex items-center justify-between gap-3 text-xs text-muted">
                  <span>
                    {invite.team_id ? `${teamName(invite.team_id)} · ` : ""}
                    {invite.max_uses
                      ? fill(leagueCopy.members.usedOf, { uses: String(invite.uses), max: String(invite.max_uses) })
                      : fill(leagueCopy.members.used, { uses: String(invite.uses) })}
                    {invite.expires_at ? ` · ${leagueCopy.members.expires} ${new Date(invite.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}
                  </span>
                  <ActionButton action={revokeInvite} fields={{ leagueId: league.id, inviteId: invite.id }} label={leagueCopy.members.revoke} variant="ghost" />
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-line pt-5">
            <NewInviteForm leagueId={league.id} teams={teamOptions} />
          </div>
        </Card>
      ) : null}

      {league.myRole !== "commissioner" ? (
        <ActionButton
          action={leaveLeague}
          fields={{ leagueId: league.id }}
          label={leagueCopy.members.leave}
          confirmText={leagueCopy.members.leaveConfirm}
          variant="danger"
          size="lg"
        />
      ) : null}
    </div>
  );
}

function MemberTools({ league, member, teams }: { league: LeagueDetail; member: LeagueMember; teams: Array<{ id: string; slot: number; name: string; open: boolean }> }) {
  const fields = { leagueId: league.id, userId: member.id };
  const name = member.display_name ?? "";
  // Co-commissioners can manage regular managers only; the database enforces this too.
  const canTouch = league.isCommissioner || member.role === "manager";
  if (!canTouch) return null;
  return (
    <details className="group rounded-2xl bg-surface-2 px-4 py-2">
      <summary className="cursor-pointer list-none py-1 text-sm font-semibold text-accent [&::-webkit-details-marker]:hidden">
        {leagueCopy.home.manage}
      </summary>
      <div className="space-y-4 py-3">
        <AssignTeamForm leagueId={league.id} userId={member.id} teams={teams} currentTeamId={member.teamId} />
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {member.teamId ? (
            <ActionButton action={memberAction} fields={{ ...fields, op: "unassign", teamId: member.teamId }} label={leagueCopy.members.unassign} />
          ) : null}
          {league.isCommissioner ? (
            member.role === "manager" ? (
              <ActionButton action={memberAction} fields={{ ...fields, op: "make_co" }} label={leagueCopy.members.makeCo} />
            ) : (
              <ActionButton action={memberAction} fields={{ ...fields, op: "make_manager" }} label={leagueCopy.members.makeManager} />
            )
          ) : null}
          {league.isCommissioner ? (
            <ActionButton
              action={memberAction}
              fields={{ ...fields, op: "transfer" }}
              label={leagueCopy.members.transfer}
              confirmText={fill(leagueCopy.members.transferConfirm, { name })}
            />
          ) : null}
          <ActionButton
            action={memberAction}
            fields={{ ...fields, op: "remove" }}
            label={leagueCopy.members.remove}
            confirmText={fill(leagueCopy.members.removeConfirm, { name })}
            variant="danger"
          />
        </div>
      </div>
    </details>
  );
}
