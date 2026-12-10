import { renderAppIcon } from "@/server/app-icon";

const ALLOWED = new Set([192, 512]);

export async function GET(request: Request, { params }: RouteContext<"/icons/[size]">) {
  const size = Number((await params).size);
  if (!ALLOWED.has(size)) return new Response("Not found", { status: 404 });
  const maskable = new URL(request.url).searchParams.get("maskable") === "1";
  return renderAppIcon(size, { maskable });
}
