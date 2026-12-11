import { teamLogoResponse } from "@/server/images";

/** An NFL team logo. */
export async function GET(_request: Request, ctx: RouteContext<"/img/team/[abbr]">) {
  const { abbr } = await ctx.params;
  return teamLogoResponse(abbr);
}
