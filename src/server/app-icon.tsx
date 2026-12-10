import "server-only";
import { ImageResponse } from "next/og";
import { getBranding } from "@/server/branding";

/** Initials for the generated icon: "Sunday Squad" -> "SS", "Fantasy" -> "F". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0]?.[0] ?? "F");
  return letters.toUpperCase();
}

/**
 * The app icon, generated from the instance branding so every self-hosted
 * copy gets its own icon. A logo URL, when set, is drawn instead of initials.
 * `maskable` adds safe-zone padding for Android adaptive icons.
 */
export async function renderAppIcon(size: number, { maskable = false, rounded = true } = {}) {
  const branding = await getBranding();
  const inner = maskable ? size * 0.7 : size;
  const name = branding.appName.trim();
  // Short names ("SZN") go on the icon whole; at favicon size, just the first letter.
  const short = name.length <= 4 && !/\s/.test(name);
  const label = short ? (size <= 48 ? name[0].toUpperCase() : name.toUpperCase()) : initials(name);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: maskable ? branding.accent : "transparent",
        }}
      >
        <div
          style={{
            width: inner,
            height: inner,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: branding.accent,
            borderRadius: rounded && !maskable ? inner * 0.04 : 0,
            color: branding.accentContrast,
            fontSize: short ? inner * (label.length > 2 ? 0.4 : 0.5) : inner * 0.46,
            fontWeight: 900,
            letterSpacing: -inner * 0.03,
            fontStyle: "italic",
          }}
        >
          {branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} width={inner * 0.8} height={inner * 0.8} alt="" />
          ) : (
            label
          )}
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
