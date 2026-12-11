import { afterEach, describe, expect, it, vi } from "vitest";
import { initials, playerPhotoSrc } from "@/components/media/player-photo";
import { badgeSvg, cleanInitials, isPlayerId, playerPhotoResponse, teamLogoResponse } from "./images";

afterEach(() => vi.unstubAllGlobals());

describe("image proxy", () => {
  it("only fetches real Sleeper ids, never arbitrary paths", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(isPlayerId("7594")).toBe(true);
    for (const bad of ["fx-KC-QB1", "../../etc", "123456789", "", "http://x"]) expect(isPlayerId(bad)).toBe(false);
    const res = await playerPhotoResponse("../../etc", "KC", "<b>");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("draws a team-color badge when the headshot is missing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 403, headers: { "content-type": "text/html" } })));
    const res = await playerPhotoResponse("11111111", "KC", "PM");
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("#E31837");
    expect(svg).toContain(">PM<");
    expect(res.headers.get("cache-control")).toMatch(/max-age=3600/);
  });

  it("passes a headshot through with long cache headers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } })));
    const res = await playerPhotoResponse("22222222", null, null);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toMatch(/max-age=604800/);
  });

  it("D/ST ids and unknown teams", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } })));
    expect((await playerPhotoResponse("KC", null, null)).headers.get("content-type")).toBe("image/png");
    const unknown = await teamLogoResponse("zzz");
    expect(unknown.headers.get("content-type")).toBe("image/svg+xml");
  });

  it("escapes and trims badge letters", () => {
    expect(cleanInitials("<script>")).toBe("SCR");
    expect(badgeSvg("A&B", null)).not.toContain("A&B");
  });

  it("builds initials and photo URLs", () => {
    expect(initials("Patrick Mahomes")).toBe("PM");
    expect(initials("Kenneth Walker III")).toBe("KW");
    expect(initials("Cher")).toBe("C");
    expect(playerPhotoSrc("7594", "Jahmyr Gibbs", "DET")).toBe("/img/player/7594?t=DET&i=JG");
  });
});
