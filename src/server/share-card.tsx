import "server-only";
import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { getBranding } from "@/server/branding";
import { SHARE_EMOJI } from "@/server/share-emoji";

/**
 * Shareable images for group chats and stories (1080×1350, portrait). Built
 * with next/og; the bundled Geist is the only font, so the loud display look
 * comes from size, weight and italics.
 */

export const SHARE_SIZE = { width: 1080, height: 1350 };
// Deep navy into the brand violet and pink: loud on a story, readable with white text.
const BG = "linear-gradient(160deg, #0e1033 0%, #3a1fa8 55%, #c2246f 100%)";
const LINE = "rgba(255,255,255,0.18)";
const MUTED = "rgba(255,255,255,0.7)";
/** The highlight color on share images (winners, top grades): sunny yellow pops on the gradient. */
export const SHARE_ACCENT = "#ffc83d";

export async function shareCard({ kicker, title, children }: { kicker: string; title: string; children: ReactNode }) {
  const branding = await getBranding();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundImage: BG, color: "#ffffff", padding: 64 }}>
        <div style={{ display: "flex", height: 14, borderRadius: 7, background: "linear-gradient(90deg, #ffc83d, #ff3d8b, #2ea8ff)", marginBottom: 48 }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              display: "flex",
              background: "#ffffff",
              color: "#17142b",
              borderRadius: 18,
              fontSize: 44,
              fontWeight: 900,
              fontStyle: "italic",
              padding: "6px 18px",
              transform: "rotate(-2deg)",
              boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
            }}
          >
            {branding.appName.toUpperCase()}
          </div>
          <div style={{ display: "flex", fontSize: 26, letterSpacing: 6, color: SHARE_ACCENT }}>{kicker.toUpperCase()}</div>
        </div>
        <div style={{ display: "flex", fontSize: 104, fontWeight: 900, fontStyle: "italic", letterSpacing: -4, marginTop: 40, lineHeight: 1 }}>{title.toUpperCase()}</div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, marginTop: 36 }}>{children}</div>
        <div style={{ display: "flex", justifyContent: "space-between", borderTop: `2px solid ${LINE}`, paddingTop: 28, fontSize: 26, color: MUTED }}>
          <span>{`// it's your szn`}</span>
          <span>fake coins · real bragging rights</span>
        </div>
      </div>
    ),
    { ...SHARE_SIZE, headers: { "cache-control": "private, max-age=300" } },
  );
}

/**
 * An emoji at a given size. The preset ones are bundled SVGs; anything else
 * falls back to text, which next/og fetches from its emoji CDN.
 */
export function Emoji({ emoji, size }: { emoji: string; size: number }) {
  const src = SHARE_EMOJI[emoji];
  // eslint-disable-next-line @next/next/no-img-element -- next/og renders plain <img>.
  return src ? <img src={src} width={size} height={size} alt="" /> : <span style={{ fontSize: size }}>{emoji}</span>;
}

export function TeamBlock({ emoji, color, name, score, sub, win, accent }: { emoji: string; color: string; name: string; score: string; sub?: string; win: boolean; accent: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 32, padding: "28px 0", borderBottom: `2px solid ${LINE}` }}>
      <div style={{ display: "flex", width: 120, height: 120, alignItems: "center", justifyContent: "center", background: color }}>
        <Emoji emoji={emoji} size={72} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 52, fontWeight: 800 }}>{name}</span>
        {sub ? <span style={{ fontSize: 28, color: MUTED }}>{sub}</span> : null}
      </div>
      <span style={{ fontSize: 120, fontWeight: 900, fontStyle: "italic", letterSpacing: -4, color: win ? accent : "rgba(255,255,255,0.45)" }}>{score}</span>
    </div>
  );
}
