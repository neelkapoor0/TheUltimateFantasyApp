import { getCurrentUser } from "@/server/auth";
import { getBranding } from "@/server/branding";
import { getLeagueInsights } from "@/server/insights";
import { getLeague } from "@/server/leagues";
import { Emoji, shareCard } from "@/server/share-card";

/** The league's Aura power rankings as a shareable image. Members only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/share/[leagueId]/aura">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { leagueId } = await ctx.params;
  const league = await getLeague(leagueId, user);
  const [ins, branding] = await Promise.all([getLeagueInsights(league), getBranding()]);
  if (ins.aura.length === 0) return new Response("No rankings yet.", { status: 404 });
  return shareCard({
    kicker: `${league.name} · ${ins.finalWeeks} wks`,
    title: "Aura rankings",
    children: (
      <div style={{ display: "flex", flexDirection: "column" }}>
        {ins.aura.slice(0, 10).map((r) => {
          const t = league.teams.find((x) => x.id === r.teamId)!;
          return (
            <div key={r.teamId} style={{ display: "flex", alignItems: "center", gap: 24, padding: "6px 0", borderBottom: "2px solid #2c2c2c" }}>
              <span style={{ width: 64, fontSize: 44, fontWeight: 900, fontStyle: "italic", color: r.rank === 1 ? branding.accent : "#6b6b6b" }}>{r.rank}</span>
              <div style={{ display: "flex", width: 54, height: 54, alignItems: "center", justifyContent: "center", background: t.logo_color }}>
                <Emoji emoji={t.logo_emoji} size={32} />
              </div>
              <span style={{ flex: 1, fontSize: 36, fontWeight: 700 }}>{t.name}</span>
              <span style={{ fontSize: 30, color: r.move && r.move > 0 ? "#34d399" : r.move && r.move < 0 ? "#f87171" : "#6b6b6b", width: 80 }}>
                {r.move ? (r.move > 0 ? `▲${r.move}` : `▼${-r.move}`) : "–"}
              </span>
              <span style={{ fontSize: 48, fontWeight: 900, fontStyle: "italic" }}>{r.aura}</span>
            </div>
          );
        })}
      </div>
    ),
  });
}
