"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";
import { copy, fill } from "@/copy/en";
import { seasonCopy } from "@/copy/season";
import { roundRobin } from "@/domain/schedule";
import { parseSettings, SLOT_TYPES } from "@/domain/settings";
import { startWeekRange } from "@/domain/schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { errorState, type FormState } from "./form-state";
import { dbMessage, requireUser, str, UUID, uuid } from "./helpers";

function refreshLeague(leagueId: string) {
  revalidatePath(`/leagues/${leagueId}`, "layout");
  refresh();
}

/** The league's current season, if the signed-in user is one of its commissioners. */
async function adminSeason(leagueId: string) {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_league_admin", { p_league: leagueId });
  if (!isAdmin) return null;
  const { data: league } = await supabase.from("leagues").select("current_season_id").eq("id", leagueId).single();
  if (!league?.current_season_id) return null;
  const { data: season } = await supabase.from("league_seasons").select("id, phase, settings").eq("id", league.current_season_id).single();
  return season;
}

async function currentWeekOf(supabase: Awaited<ReturnType<typeof createClient>>, seasonId: string): Promise<number> {
  const { data } = await supabase.rpc("league_current_week", { p_season: seasonId });
  return typeof data === "number" && data > 0 ? data : 1;
}

// ---------------------------------------------------------------------------
// Schedule and season start
// ---------------------------------------------------------------------------

export async function generateSchedule(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const leagueId = uuid(formData, "leagueId");
  if (!leagueId) return errorState(copy.common.somethingWrong);
  const season = await adminSeason(leagueId);
  if (!season) return errorState(copy.common.somethingWrong);
  const parsed = parseSettings(season.settings);
  if (!parsed.ok) return errorState(copy.common.somethingWrong);

  const supabase = await createClient();
  const weeks = parsed.settings.schedule.regularSeasonWeeks;
  const { first, last } = startWeekRange(parsed.settings, await currentWeekOf(supabase, season.id));
  const startWeek = Number(str(formData, "startWeek")) || first;
  // Weeks already played can't be scheduled: they'd be scored as empty lineups.
  if (startWeek < first) return errorState(fill(seasonCopy.schedule.tooEarly, { week: String(first) }));
  if (startWeek > last) return errorState(fill(seasonCopy.schedule.doesntFit, { week: String(startWeek) }));

  const { data: teams } = await supabase.from("teams").select("id").eq("season_id", season.id).order("slot");
  if (!teams || teams.length < 2) return errorState(seasonCopy.schedule.tooFewTeams);

  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const matchups = roundRobin(
    teams.map((t) => t.id as string),
    weeks,
    seed,
  ).map((m) => ({ ...m, week: m.week + startWeek - 1 }));

  // create_schedule is service-only; it re-checks that this user is a commissioner.
  const { error } = await createAdminClient().rpc("create_schedule", { p_actor: user.id, p_season: season.id, p_matchups: matchups });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: seasonCopy.schedule.generated };
}

export async function startSeason(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const seasonId = uuid(formData, "seasonId");
  if (!leagueId || !seasonId) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_season", { p_season: seasonId });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: seasonCopy.schedule.started };
}

// ---------------------------------------------------------------------------
// Lineups
// ---------------------------------------------------------------------------

const lineupInput = z.object({
  leagueId: z.string().regex(UUID),
  teamId: z.string().regex(UUID),
  week: z.number().int().min(1).max(22),
  lineup: z
    .array(z.object({ player_id: z.string().min(1).max(32), slot: z.enum(SLOT_TYPES) }))
    .max(60),
});

export interface LineupResult {
  ok: boolean;
  message: string;
  /** The player the database refused to move, to highlight. */
  playerId?: string;
}

export async function saveLineup(input: z.input<typeof lineupInput>): Promise<LineupResult> {
  await requireUser();
  const parsed = lineupInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: copy.common.somethingWrong };
  const { leagueId, teamId, week, lineup } = parsed.data;
  const supabase = await createClient();
  // The database enforces ownership, eligibility, slot counts and kickoff locks.
  const { error } = await supabase.rpc("set_lineup", { p_team: teamId, p_week: week, p_lineup: lineup });
  if (error) {
    const detail = (error as { details?: string }).details;
    return { ok: false, message: dbMessage(error), playerId: detail && /^[A-Za-z0-9_-]{1,32}$/.test(detail) ? detail : undefined };
  }
  revalidatePath(`/leagues/${leagueId}`, "layout");
  return { ok: true, message: seasonCopy.lineup.saved };
}

// ---------------------------------------------------------------------------
// Commissioner roster tools (free agency and waivers arrive in milestone 4)
// ---------------------------------------------------------------------------

const PLAYER_ID = /^[A-Za-z0-9_-]{1,32}$/;

export async function commissionerAddPlayer(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  const playerId = str(formData, "playerId");
  if (!leagueId || !teamId || !PLAYER_ID.test(playerId)) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("commissioner_add_player", { p_team: teamId, p_player: playerId });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: seasonCopy.roster.added };
}

export async function commissionerDropPlayer(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const leagueId = uuid(formData, "leagueId");
  const teamId = uuid(formData, "teamId");
  const playerId = str(formData, "playerId");
  if (!leagueId || !teamId || !PLAYER_ID.test(playerId)) return errorState(copy.common.somethingWrong);
  const supabase = await createClient();
  const { error } = await supabase.rpc("commissioner_drop_player", { p_team: teamId, p_player: playerId });
  if (error) return errorState(dbMessage(error));
  refreshLeague(leagueId);
  return { status: "success", message: seasonCopy.roster.dropped };
}
