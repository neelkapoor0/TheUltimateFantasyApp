import Link from "next/link";
import { getBranding } from "@/server/branding";

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0][0]).toUpperCase();
}

/** The instance's logo (or initials) and name. */
export async function BrandMark({ href = "/", size = "md" }: { href?: string; size?: "md" | "lg" }) {
  const branding = await getBranding();
  const box = size === "lg" ? "h-14 w-14 text-xl" : "h-9 w-9 text-sm";
  return (
    <Link href={href} className="inline-flex items-center gap-3">
      <span className={`inline-flex ${box} -skew-x-6 items-center justify-center rounded-xl bg-accent font-display font-bold text-accent-contrast shadow-[0_0_20px_-6px_var(--accent)]`}>
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-full w-full rounded-2xl object-cover" />
        ) : (
          initials(branding.appName)
        )}
      </span>
      <span className={`font-display font-bold uppercase tracking-wide ${size === "lg" ? "text-2xl" : "text-lg"}`}>
        {branding.appName}
      </span>
    </Link>
  );
}
