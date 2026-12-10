"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { copy } from "@/copy/en";
import { leagueCopy } from "@/copy/leagues";
import {
  applySectionChange,
  defaultSettings,
  describeChanges,
  MAX_TEAMS,
  MIN_TEAMS,
  needsRecalculationChoice,
  NFL_WEEKS,
  parseSettings,
  sectionLockReason,
  type LeagueSettings,
  type SeasonPhase,
  type SettingsSection,
} from "@/domain/settings";
import { isPresetColor, isPresetEmoji } from "@/lib/avatars";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isClean } from "@/safety/word-filter";
import { currentNflSeason } from "@/server/leagues";
import { errorState, type FormState } from "./form-state";
import { dbMessage, requireUser, str, uuid } from "./helpers";

// ---------------------------------------------------------------------------
// helpers

function validTimeZone(tz: string): string | null {
  if (!tz) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

function cleanName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function refreshLeague(leagueId: string) {
  revalidatePath(`/leagues/${leagueId}`, "layout");
  revalidatePath("/leagues");
  refresh();
}

const ok = (message?: string): FormState => ({ status: "success", message });

// ---------------------------------------------------------------------------
// create & join

export async function createLeague(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = cleanName(str(formData, "name"));
  const teamName = cleanName(str(formData, "teamName"));
  const teamCount = Number(str(formData, "teamCount"));
  const preset = str(formData, "preset");
  const timeZone = validTimeZone(str(formData, "timeZone")) ?? user.profile.time_zone ?? "UTC";
  const values = { name, teamName, teamCount: String(teamCount), preset, timeZone };

  const fieldErrors: Record<string, string> = {};
  if (name.length < 3 || name.length > 40) fieldErrors.name = leagueCopy.create.errors.nameLength;
  else if (!isClean(name)) fieldErrors.name = leagueCopy.create.errors.blocked;
  if (teamName.length < 2 || teamName.length > 30) fieldErrors.teamName = leagueCopy.create.errors.teamNameLength;
  else if (!isClean(teamName)) fieldErrors.teamName = leagueCopy.create.errors.blocked;
  if (!Number.isInteger(teamCount) || teamCount < MIN_TEAMS || teamCount > MAX_TEAMS) {
    fieldErrors.teamCount = leagueCopy.create.teamCountHint;
  }
  if (Object.keys(fieldErrors).length) return errorState("", { fieldErrors, values });

  const settings = defaultSettings({
    teamCount,
    format: preset === "half_ppr" || preset === "standard" || preset === "superflex" ? preset : "ppr",
  });

  const { data, error } = await createAdminClient().rpc("create_league", {
    p_actor: user.id,
    p_name: name,
    p_time_zone: timeZone,
    p_season: currentNflSeason(),
    p_settings: settings,
    p_team_name: teamName,
  });
  if (error || typeof data !== "string") return errorState(dbMessage(error), { values });

  revalidatePath("/leagues");
  redirect(`/leagues/${data}`);
}

export async function joinLeague(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const code = str(formData, "code").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z2-9]{8}$/.test(code)) {
    return errorState("", { fieldErrors: { code: leagueCopy.join.invalidCode }, values: { code } });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_league", { p_code: code });
  if (error || typeof data !== "string") return errorState(dbMessage(error), { values: { code } });
  revalidatePath("/leagues");
  redirect(`/leagues/${data}`);
}

// ---------------------------------------------------------------------------
// invites

export async function createInvite(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  if (!leagueId) return errorState(copy.common.somethingWrong);
  const maxUses = Math.max(0, Math.min(100, Number(str(formData, "maxUses")) || 0));
  const expiresHours = Math.max(0, Math.min(24 * 30, Number(str(formData, "expiresHours")) || 0));
  const teamId = uuid(formData, "teamId");

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_invite", {
    p_league: leagueId,
    p_max_uses: maxUses,
    p_expires_hours: expiresHours,
    p_team: teamId,
  });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return ok(leagueCopy.members.created);
}

export async function revokeInvite(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const inviteId = uuid(formData, "inviteId");
  if (!leagueId || !inviteId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_invite", { p_invite: inviteId });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return ok();
}

// ---------------------------------------------------------------------------
// members & teams

type MemberOp = "remove" | "make_co" | "make_manager" | "transfer" | "unassign";

export async function memberAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const userId = uuid(formData, "userId");
  const op = str(formData, "op") as MemberOp;
  if (!leagueId || !userId) return errorState(copy.common.somethingWrong);

  const supabase = await createClient();
  let result: { error: { code?: string; message?: string } | null };
  switch (op) {
    case "remove":
      result = await supabase.rpc("remove_member", { p_league: leagueId, p_user: userId });
      break;
    case "make_co":
      result = await supabase.rpc("set_member_role", { p_league: leagueId, p_user: userId, p_role: "co_commissioner" });
      break;
    case "make_manager":
      result = await supabase.rpc("set_member_role", { p_league: leagueId, p_user: userId, p_role: "manager" });
      break;
    case "transfer":
      result = await supabase.rpc("transfer_commissioner", { p_league: leagueId, p_user: userId });
      break;
    case "unassign": {
      const teamId = uuid(formData, "teamId");
      if (!teamId) return errorState(copy.common.somethingWrong);
      result = await supabase.rpc("remove_team_manager", { p_team: teamId, p_user: userId });
      break;
    }
    default:
      return errorState(copy.common.somethingWrong);
  }
  if (result.error) return errorState(dbMessage(result.error));
  refreshLeague(leagueId);
  return ok();
}

export async function assignTeam(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const userId = uuid(formData, "userId");
  const teamId = uuid(formData, "teamId");
  if (!leagueId || !userId) return errorState(copy.common.somethingWrong);
  if (!teamId) return errorState(leagueCopy.members.assignNone);
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_team_manager", {
    p_team: teamId,
    p_user: userId,
    p_replace: str(formData, "mode") !== "add",
  });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return ok();
}

export async function leaveLeague(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  if (!leagueId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("leave_league", { p_league: leagueId });
  if (error) return errorState(dbMessage(error));
  revalidatePath("/leagues");
  redirect("/leagues");
}

export async function updateTeam(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  if (!leagueId || !teamId) return errorState(copy.common.somethingWrong);
  const name = cleanName(str(formData, "name"));
  const emoji = str(formData, "logoEmoji");
  const color = str(formData, "logoColor");
  const values = { name, logoEmoji: emoji, logoColor: color };

  if (name.length < 2 || name.length > 30) return errorState("", { fieldErrors: { name: leagueCopy.team.errors.length }, values });
  if (!isClean(name)) return errorState("", { fieldErrors: { name: leagueCopy.team.errors.blocked }, values });

  if (await isArchived(leagueId)) return errorState(leagueCopy.home.archivedBanner, { values });

  const { error } = await createAdminClient().rpc("update_team", {
    p_actor: user.id,
    p_team: teamId,
    p_name: name,
    p_emoji: isPresetEmoji(emoji) ? emoji : "",
    p_color: isPresetColor(color) ? color : "",
  });
  if (error) return errorState(dbMessage(error), { values });
  refreshLeague(leagueId);
  return ok(leagueCopy.team.saved);
}

// ---------------------------------------------------------------------------
// league status

export async function setLeagueStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const status = str(formData, "status");
  if (!leagueId || (status !== "active" && status !== "archived")) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_league_status", { p_league: leagueId, p_status: status });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return ok();
}

export async function deleteLeague(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  if (!leagueId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_league", { p_league: leagueId, p_confirm_name: str(formData, "confirmName") });
  if (error) return errorState(dbMessage(error));
  revalidatePath("/leagues");
  redirect("/leagues");
}

async function isArchived(leagueId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("leagues").select("status").eq("id", leagueId).maybeSingle();
  return data?.status === "archived";
}

// ---------------------------------------------------------------------------
// settings

const SECTIONS: SettingsSection[] = ["general", "scoring", "roster", "lineup", "waivers", "trades", "schedule", "draft", "fun"];

/**
 * Save one settings section. The client sends that section as JSON; the server
 * merges it into the stored settings, validates the whole document with the
 * same Zod schema used everywhere, and records a readable change summary.
 */
export async function saveLeagueSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const section = str(formData, "section") as SettingsSection;
  if (!leagueId || !SECTIONS.includes(section)) return errorState(copy.common.somethingWrong);

  let payload: unknown;
  try {
    payload = JSON.parse(str(formData, "payload"));
  } catch {
    return errorState(copy.common.somethingWrong);
  }

  const supabase = await createClient();
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, time_zone, status, current_season_id")
    .eq("id", leagueId)
    .maybeSingle();
  if (!league?.current_season_id) return errorState(copy.common.somethingWrong);
  if (league.status === "archived") return errorState(leagueCopy.home.archivedBanner);

  const { data: season } = await supabase
    .from("league_seasons")
    .select("id, phase, settings")
    .eq("id", league.current_season_id)
    .single();
  if (!season) return errorState(copy.common.somethingWrong);
  const phase = season.phase as SeasonPhase;

  const lock = sectionLockReason(section, phase);
  const current = parseSettings(season.settings);
  if (!current.ok) return errorState(copy.common.somethingWrong);
  const before = current.settings;

  const admin = createAdminClient();
  const summary: string[] = [];

  if (section === "general") {
    const p = (payload ?? {}) as { name?: unknown; timeZone?: unknown; teamCount?: unknown };
    const name = cleanName(String(p.name ?? ""));
    const timeZone = validTimeZone(String(p.timeZone ?? "")) ?? league.time_zone;
    if (name.length < 3 || name.length > 40) return errorState(leagueCopy.create.errors.nameLength);
    if (!isClean(name)) return errorState(leagueCopy.create.errors.blocked);

    if (name !== league.name || timeZone !== league.time_zone) {
      const { error } = await admin.rpc("update_league", {
        p_actor: user.id,
        p_league: leagueId,
        p_name: name,
        p_time_zone: timeZone,
      });
      if (error) return errorState(dbMessage(error));
    }

    if (Number(p.teamCount) === before.teamCount) {
      refreshLeague(leagueId);
      return ok(leagueCopy.settings.saved);
    }
    if (lock) return errorState(lock);
  } else if (lock) {
    return errorState(lock);
  }

  const parsed = applySectionChange(before, section, payload);
  if (!parsed.ok) return errorState(parsed.errors.map((e) => e.message).join(" "));
  const next: LeagueSettings = parsed.settings;

  summary.push(...describeChanges(before, next));
  if (summary.length === 0) return ok(leagueCopy.settings.noChanges);

  let applyMode: "immediate" | "forward" | "recalculate" = "immediate";
  let effectiveWeek: number | null = null;
  if (needsRecalculationChoice(section, phase)) {
    applyMode = str(formData, "applyMode") === "recalculate" ? "recalculate" : "forward";
    const week = Number(str(formData, "effectiveWeek"));
    effectiveWeek = applyMode === "forward" && Number.isInteger(week) && week >= 1 && week <= NFL_WEEKS ? week : null;
    if (applyMode === "forward" && effectiveWeek === null) effectiveWeek = 1;
  }

  const { error } = await admin.rpc("update_league_settings", {
    p_actor: user.id,
    p_season: season.id,
    p_section: section,
    p_settings: next,
    p_apply_mode: applyMode,
    p_effective_week: effectiveWeek,
    p_summary: summary.slice(0, 50),
  });
  if (error) return errorState(dbMessage(error));

  refreshLeague(leagueId);
  return ok(leagueCopy.settings.saved);
}
