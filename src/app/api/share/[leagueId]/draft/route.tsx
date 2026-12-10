import { draftCopy } from "@/copy/draft";
import { draftGrades } from "@/domain/draft";
import { getCurrentUser } from "@/server/auth";
import { getBranding } from "@/server/branding";
import { getDraft } from "@/server/draft";
import { getLeague } from "@/server/leagues";
import { Emoji, shareCard } from "@/server/share-card";

/** Every team's draft grade as a shareable image, once the draft is done. Members only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/share/[leagueId]/draft">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { leagueId } = await ctx.params;
  const league = await getLeague(leagueId, user);
  const [draft, branding] = await Promise.all([getDraft(league), getBranding()]);
  const picks = draft?.picks ?? [];
  if (!draft || draft.clock.status !== "complete" || picks.length === 0) return new Response("No draft grades yet.", { status: 404 });
  const grades = draftGrades(picks.map((p) => ({ teamId: p.teamId, overall: p.overall, value: p.value })));
  const color = (grade: string) => (grade.startsWith("A") ? branding.accent : grade.startsWith("B") ? "#3ddc84" : grade.startsWith("C") ? "#ffd60a" : "#ff5c5c");
  return shareCard({
    kicker: league.name,
    title: draftCopy.recap.grades,
    children: (
      <div style={{ display: "flex", flexDirection: "column" }}>
        {grades.slice(0, 12).map((g) => {
          const t = league.teams.find((x) => x.id === g.teamId);
          if (!t) return null;
          return (
            <div key={g.teamId} style={{ display: "flex", alignItems: "center", gap: 24, padding: "7px 0", borderBottom: "2px solid #2c2c2c" }}>
              <span style={{ display: "flex", width: 88, height: 60, alignItems: "center", justifyContent: "center", border: `3px solid ${color(g.grade)}`, color: color(g.grade), fontSize: 40, fontWeight: 900 }}>
                {g.grade}
              </span>
              <div style={{ display: "flex", width: 54, height: 54, alignItems: "center", justifyContent: "center", background: t.logo_color }}>
                <Emoji emoji={t.logo_emoji} size={32} />
              </div>
              <span style={{ flex: 1, fontSize: 36, fontWeight: 700 }}>{t.name}</span>
              <span style={{ fontSize: 30, color: g.overExpected >= 0 ? "#3ddc84" : "#ff5c5c" }}>
                {g.overExpected >= 0 ? "+" : ""}
                {g.overExpected.toFixed(1)}
              </span>
            </div>
          );
        })}
      </div>
    ),
  });
}
