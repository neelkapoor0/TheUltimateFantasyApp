import { Suspense } from "react";
import type { Metadata } from "next";
import { leagueCopy } from "@/copy/leagues";
import { needsRecalculationChoice, sectionLockReason, SECTION_LABELS, type SettingsSection } from "@/domain/settings";
import { createClient } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { getBranding } from "@/server/branding";
import { getLeague, listSettingsHistory } from "@/server/leagues";
import { setLeagueStatus } from "@/server/actions/leagues";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ActionButton } from "@/components/leagues/action-form";
import { DeleteLeagueForm } from "@/components/leagues/settings/danger-zone";
import {
  DraftEditor,
  FunEditor,
  GeneralEditor,
  LineupEditor,
  RosterEditor,
  ScheduleEditor,
  ScoringEditor,
  TradesEditor,
  WaiversEditor,
  type EditorContext,
} from "@/components/leagues/settings/editors";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "League settings" };

const TIME_ZONES = Intl.supportedValuesOf("timeZone");
const SECTIONS: SettingsSection[] = ["general", "scoring", "roster", "lineup", "waivers", "trades", "schedule", "draft", "fun"];

export default function LeagueSettingsPage({ params }: PageProps<"/leagues/[leagueId]/settings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LeagueSettings params={params} />
    </Suspense>
  );
}

async function LeagueSettings({ params }: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await params;
  const user = await requireOnboardedUser();
  const league = await getLeague(leagueId, user);
  const supabase = await createClient();
  const [branding, history, minor] = await Promise.all([
    getBranding(),
    listSettingsHistory(league.seasonId),
    supabase.rpc("my_league_has_minor", { p_league: league.id }),
  ]);
  const active = league.status === "active";
  const settings = league.settings;
  const nameById = new Map(league.members.map((m) => [m.id, m.display_name ?? ""]));

  const ctx: EditorContext = {
    leagueId: league.id,
    canEdit: league.isAdmin && active,
    locks: Object.fromEntries(SECTIONS.map((sec) => [sec, sectionLockReason(sec, league.phase)])),
    askApplyMode: needsRecalculationChoice("scoring", league.phase),
    currencyName: branding.currencyName,
    coinPicksAllowed: branding.coinPicksEnabled,
    aiAllowed: branding.aiEnabled,
    hasMinor: minor.data === true,
  };
  const timeZones = TIME_ZONES.includes(league.timeZone) ? TIME_ZONES : [league.timeZone, ...TIME_ZONES];

  return (
    <div className="space-y-4">
      {!ctx.canEdit ? <p className="text-sm text-muted">{leagueCopy.settings.viewOnly}</p> : null}
      {league.settingsError ? <p className="text-sm text-danger">{league.settingsError}</p> : null}

      <GeneralEditor ctx={ctx} saved={{ name: league.name, timeZone: league.timeZone, teamCount: settings.teamCount }} timeZones={timeZones} />
      <ScoringEditor ctx={ctx} saved={settings.scoring} />
      <RosterEditor ctx={ctx} saved={settings.roster} />
      <LineupEditor ctx={ctx} saved={settings.lineup} />
      <WaiversEditor ctx={ctx} saved={settings.waivers} />
      <TradesEditor ctx={ctx} saved={settings.trades} teamCount={settings.teamCount} />
      <ScheduleEditor ctx={ctx} saved={settings.schedule} teamCount={settings.teamCount} />
      <DraftEditor ctx={ctx} saved={settings.draft} />
      <FunEditor ctx={ctx} saved={settings.fun} />

      <Card className="space-y-3">
        <CardTitle>{leagueCopy.settings.history}</CardTitle>
        {history.length === 0 ? <p className="text-sm text-muted">{leagueCopy.settings.historyEmpty}</p> : null}
        <ul className="space-y-4">
          {history.map((change) => (
            <li key={change.id} className="space-y-1">
              <p className="text-sm">
                <span className="font-semibold">{SECTION_LABELS[change.section as SettingsSection] ?? change.section}</span>
                <span className="text-muted">
                  {" · "}
                  {nameById.get(change.changed_by ?? "") || "—"}
                  {" · "}
                  {new Date(change.changed_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  {change.apply_mode === "forward" && change.effective_week ? ` · from week ${change.effective_week}` : ""}
                  {change.apply_mode === "recalculate" ? " · recalculated" : ""}
                </span>
              </p>
              <ul className="space-y-0.5 text-xs text-muted">
                {change.summary.slice(0, 8).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
                {change.summary.length > 8 ? <li>+{change.summary.length - 8} more</li> : null}
              </ul>
            </li>
          ))}
        </ul>
      </Card>

      {league.isCommissioner ? (
        <Card className="space-y-5 border-danger/30">
          <CardTitle className="text-danger">{leagueCopy.settings.danger.title}</CardTitle>
          <div className="space-y-2">
            <p className="text-sm text-muted">{leagueCopy.settings.danger.archiveHint}</p>
            <ActionButton
              action={setLeagueStatus}
              fields={{ leagueId: league.id, status: active ? "archived" : "active" }}
              label={active ? leagueCopy.settings.danger.archive : leagueCopy.settings.danger.restore}
              variant="secondary"
              size="md"
            />
          </div>
          <div className="space-y-2 border-t border-line pt-5">
            <p className="text-sm text-muted">{leagueCopy.settings.danger.deleteHint}</p>
            <DeleteLeagueForm leagueId={league.id} leagueName={league.name} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
