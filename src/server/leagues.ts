import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { parseSettings, type LeagueSettings, type SeasonPhase } from "@/domain/settings";
import { createClient } from "@/lib/supabase/server";
import type { CurrentUser } from "@/server/auth";
import { tickLeague } from "@/server/transactions";

export type LeagueRole = "commissioner" | "co_commissioner" | "manager";

export interface LeagueSummary {
  id: string;
  name: string;
  status: "active" | "archived";
  role: LeagueRole;
  season: number | null;
  phase: SeasonPhase | null;
  teamCount: number;
  myTeam: { id: string; name: string; logo_emoji: string; logo_color: string } | null;
}

export interface MemberProfile {
  id: string;
  display_name: string | null;
  avatar_emoji: string;
  avatar_color: string;
}

export interface TeamWithManagers {
  id: string;
  slot: number;
  name: string;
  logo_emoji: string;
  logo_color: string;
  waiver_priority: number;
  waiver_coins_remaining: number;
  managers: MemberProfile[];
}

export interface LeagueMember extends MemberProfile {
  role: LeagueRole;
  joined_at: string;
  muted_until: string | null;
  teamId: string | null;
}

export interface LeagueDetail {
  id: string;
  name: string;
  status: "active" | "archived";
  timeZone: string;
  createdBy: string | null;
  seasonId: string;
  season: number;
  phase: SeasonPhase;
  settings: LeagueSettings;
  /** Present when stored settings failed validation (shouldn't happen). */
  settingsError: string | null;
  teams: TeamWithManagers[];
  members: LeagueMember[];
  myRole: LeagueRole;
  myTeamId: string | null;
  isAdmin: boolean;
  isCommissioner: boolean;
}

/** Leagues the signed-in user belongs to, newest first. */
export const listMyLeagues = cache(async (userId: string): Promise<LeagueSummary[]> => {
  const supabase = await createClient();
  const { data: memberships } = await supabase
    .from("league_members")
    .select("role, league:leagues(id, name, status, current_season_id, created_at)")
    .eq("user_id", userId);

  type Row = {
    role: LeagueRole;
    league: { id: string; name: string; status: "active" | "archived"; current_season_id: string | null; created_at: string } | null;
  };
  const rows = ((memberships ?? []) as unknown as Row[]).filter((r) => r.league);
  const seasonIds = rows.map((r) => r.league!.current_season_id).filter((id): id is string => !!id);
  if (rows.length === 0) return [];

  const [{ data: seasons }, { data: myTeams }] = await Promise.all([
    supabase.from("league_seasons").select("id, season, phase, settings").in("id", seasonIds),
    supabase
      .from("team_managers")
      .select("season_id, team:teams(id, name, logo_emoji, logo_color)")
      .eq("user_id", userId)
      .in("season_id", seasonIds),
  ]);

  const seasonById = new Map((seasons ?? []).map((s) => [s.id as string, s]));
  type TeamRow = { season_id: string; team: LeagueSummary["myTeam"] };
  const teamBySeason = new Map(((myTeams ?? []) as unknown as TeamRow[]).map((m) => [m.season_id, m.team]));

  // Active leagues first, newest first within each group.
  rows.sort((a, b) =>
    a.league!.status === b.league!.status
      ? b.league!.created_at.localeCompare(a.league!.created_at)
      : a.league!.status === "active"
        ? -1
        : 1,
  );
  return rows
    .map(({ role, league }): LeagueSummary => {
      const season = league!.current_season_id ? seasonById.get(league!.current_season_id) : undefined;
      return {
        id: league!.id,
        name: league!.name,
        status: league!.status,
        role,
        season: (season?.season as number | undefined) ?? null,
        phase: (season?.phase as SeasonPhase | undefined) ?? null,
        teamCount: Number((season?.settings as { teamCount?: number } | undefined)?.teamCount ?? 0),
        myTeam: league!.current_season_id ? (teamBySeason.get(league!.current_season_id) ?? null) : null,
      };
    });
});

/** Everything the league pages need. 404s if the user isn't a member (RLS hides it). */
export const getLeague = cache(async (leagueId: string, user: CurrentUser): Promise<LeagueDetail> => {
  if (!/^[0-9a-f-]{36}$/i.test(leagueId)) notFound();
  const supabase = await createClient();

  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, status, time_zone, created_by, current_season_id")
    .eq("id", leagueId)
    .maybeSingle();
  if (!league || !league.current_season_id) notFound();
  // Settle anything due (waiver runs, trades past review) before reading rosters.
  await tickLeague(league.current_season_id);

  const [{ data: season }, { data: teams }, { data: managers }, { data: members }] = await Promise.all([
    supabase.from("league_seasons").select("id, season, phase, settings").eq("id", league.current_season_id).single(),
    supabase
      .from("teams")
      .select("id, slot, name, logo_emoji, logo_color, waiver_priority, waiver_coins_remaining")
      .eq("season_id", league.current_season_id)
      .order("slot"),
    supabase.from("team_managers").select("team_id, user_id").eq("season_id", league.current_season_id),
    supabase.from("league_members").select("user_id, role, joined_at, muted_until").eq("league_id", leagueId),
  ]);

  const memberIds = (members ?? []).map((m) => m.user_id as string);
  const { data: profiles } = memberIds.length
    ? await supabase.from("profiles").select("id, display_name, avatar_emoji, avatar_color").in("id", memberIds)
    : { data: [] as MemberProfile[] };
  const profileById = new Map((profiles ?? []).map((p) => [p.id as string, p as MemberProfile]));
  const unknownProfile = (id: string): MemberProfile => ({ id, display_name: null, avatar_emoji: "👤", avatar_color: "#334155" });

  const teamByUser = new Map((managers ?? []).map((m) => [m.user_id as string, m.team_id as string]));
  const teamList: TeamWithManagers[] = (teams ?? []).map((team) => ({
    ...(team as Omit<TeamWithManagers, "managers">),
    managers: (managers ?? [])
      .filter((m) => m.team_id === team.id)
      .map((m) => profileById.get(m.user_id as string) ?? unknownProfile(m.user_id as string)),
  }));

  const roleOrder: Record<LeagueRole, number> = { commissioner: 0, co_commissioner: 1, manager: 2 };
  const memberList: LeagueMember[] = (members ?? [])
    .map((m) => ({
      ...(profileById.get(m.user_id as string) ?? unknownProfile(m.user_id as string)),
      role: m.role as LeagueRole,
      joined_at: m.joined_at as string,
      muted_until: (m.muted_until as string | null) ?? null,
      teamId: teamByUser.get(m.user_id as string) ?? null,
    }))
    .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || (a.display_name ?? "").localeCompare(b.display_name ?? ""));

  const me = memberList.find((m) => m.id === user.id);
  if (!me || !season) notFound();

  const parsed = parseSettings(season.settings);

  return {
    id: league.id,
    name: league.name,
    status: league.status as "active" | "archived",
    timeZone: league.time_zone,
    createdBy: league.created_by,
    seasonId: season.id,
    season: season.season,
    phase: season.phase as SeasonPhase,
    settings: parsed.ok ? parsed.settings : (season.settings as LeagueSettings),
    settingsError: parsed.ok ? null : parsed.errors.map((e) => `${e.path}: ${e.message}`).join("; "),
    teams: teamList,
    members: memberList,
    myRole: me.role,
    myTeamId: me.teamId,
    isAdmin: me.role !== "manager",
    isCommissioner: me.role === "commissioner",
  };
});

export interface InviteRow {
  id: string;
  code: string;
  team_id: string | null;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

/** Active invites for commissioners (RLS only returns them to league admins). */
export async function listInvites(leagueId: string): Promise<InviteRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("league_invites")
    .select("id, code, team_id, max_uses, uses, expires_at, revoked_at, created_at")
    .eq("league_id", leagueId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  // Hide used-up and expired invites; "now" is fine here because it only affects display.
  return ((data ?? []) as InviteRow[]).filter(
    (i) => (i.max_uses === null || i.uses < i.max_uses) && (i.expires_at === null || Date.parse(i.expires_at) > Date.now()),
  );
}

export interface SettingsChange {
  id: number;
  section: string;
  changed_at: string;
  changed_by: string | null;
  apply_mode: string;
  effective_week: number | null;
  summary: string[];
}

export async function listSettingsHistory(seasonId: string): Promise<SettingsChange[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("league_settings_history")
    .select("id, section, changed_at, changed_by, apply_mode, effective_week, summary")
    .eq("season_id", seasonId)
    .order("changed_at", { ascending: false })
    .limit(30);
  return (data ?? []) as SettingsChange[];
}

/** The NFL season a new league plays: before March, it's still last year's season. */
export function currentNflSeason(today: Date = new Date()): number {
  const year = today.getUTCFullYear();
  return today.getUTCMonth() + 1 >= 3 ? year : year - 1;
}
