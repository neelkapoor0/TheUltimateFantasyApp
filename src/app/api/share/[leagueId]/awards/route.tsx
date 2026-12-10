import { fill } from "@/copy/en";
import { insightsCopy } from "@/copy/insights";
import { getCurrentUser } from "@/server/auth";
import { getBranding } from "@/server/branding";
import { awardLines, getLeagueInsights, type AwardTone } from "@/server/insights";
import { getLeague } from "@/server/leagues";
import { shareCard } from "@/server/share-card";

/** The latest final week's awards as a shareable image. Members only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/share/[leagueId]/awards">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { leagueId } = await ctx.params;
  const league = await getLeague(leagueId, user);
  const [ins, branding] = await Promise.all([getLeagueInsights(league), getBranding()]);
  if (!ins.awards) return new Response("No awards yet.", { status: 404 });
  const tone: Record<AwardTone, string> = { gold: "#ffd60a", cold: "#7cc4ff", accent: branding.accent, bad: "#ff5c5c", hot: "#ff6b2c" };
  return shareCard({
    kicker: league.name,
    title: fill(insightsCopy.awards.title, { week: String(ins.awards.week) }),
    children: (
      <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
        {awardLines(league, ins.awards).map((it) => (
          <div key={it.label} style={{ display: "flex", flexDirection: "column", gap: 10, borderLeft: `8px solid ${tone[it.tone]}`, paddingLeft: 24 }}>
            <span style={{ fontSize: 30, fontWeight: 800, letterSpacing: 4, textTransform: "uppercase", color: tone[it.tone] }}>{it.label}</span>
            <span style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.2 }}>{it.line}</span>
          </div>
        ))}
      </div>
    ),
  });
}
