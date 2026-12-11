import { playerPhotoResponse } from "@/server/images";

/** A player's headshot (`?t=KC&i=PM` gives the fallback badge its team color and letters). */
export async function GET(request: Request, ctx: RouteContext<"/img/player/[id]">) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  return playerPhotoResponse(id, url.searchParams.get("t"), url.searchParams.get("i"));
}
