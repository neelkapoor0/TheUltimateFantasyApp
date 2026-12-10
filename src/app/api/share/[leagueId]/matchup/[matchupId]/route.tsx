import { getCurrentUser } from "@/server/auth";
import { getBranding } from "@/server/branding";
import { getLeague } from "@/server/leagues";
import { createClient } from "@/lib/supabase/server";
import { shareCard, TeamBlock } from "@/server/share-card";

/** A final (or live) matchup as a shareable image. Members only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/share/[leagueId]/matchup/[matchupId]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { leagueId, matchupId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(matchupId)) return new Response("Not found.", { status: 404 });
  const league = await getLeague(leagueId, user);
  const supabase = await createClient();
  const { data: m } = await supabase
    .from("matchups")
    .select("week, home_team_id, away_team_id, home_points, away_points, is_final")
    .eq("id", matchupId)
    .eq("season_id", league.seasonId)
    .maybeSingle();
  if (!m || !m.away_team_id) return new Response("Not found.", { status: 404 });
  const branding = await getBranding();
  const team = (id: string) => league.teams.find((t) => t.id === id)!;
  const home = team(m.home_team_id);
  const away = team(m.away_team_id);
  const hp = Number(m.home_points);
  const ap = Number(m.away_points);
  const margin = Math.abs(hp - ap).toFixed(1);
  return shareCard({
    kicker: `${league.name} · wk ${m.week}`,
    title: m.is_final ? (hp === ap ? "Dead even." : `${(hp > ap ? home : away).name} by ${margin}.`) : "Still sweating.",
    children: (
      <div style={{ display: "flex", flexDirection: "column" }}>
        <TeamBlock emoji={home.logo_emoji} color={home.logo_color} name={home.name} score={hp.toFixed(1)} win={hp >= ap} accent={branding.accent} />
        <TeamBlock emoji={away.logo_emoji} color={away.logo_color} name={away.name} score={ap.toFixed(1)} win={ap >= hp} accent={branding.accent} />
        <div style={{ display: "flex", marginTop: 40, fontSize: 32, letterSpacing: 6, color: "#8a8a8a" }}>{m.is_final ? "FINAL" : "LIVE"}</div>
      </div>
    ),
  });
}
