import Link from "next/link";
import { getBranding } from "@/server/branding";
import { cn } from "@/lib/cn";

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0][0]).toUpperCase();
}

/**
 * The instance's mark: a tilted gradient pill. Short names (like
 * the default "SZN") go in the block whole; longer names get initials in the
 * block and the full name beside it.
 */
export async function BrandMark({ href = "/", size = "md" }: { href?: string; size?: "md" | "lg" }) {
  const branding = await getBranding();
  const name = branding.appName.trim();
  const short = name.length <= 4 && !/\s/.test(name);
  const lg = size === "lg";
  return (
    <Link href={href} className="group inline-flex items-center gap-3" aria-label={name}>
      <span
        className={cn(
          "grad-hype hard inline-flex -rotate-3 items-center justify-center overflow-hidden rounded-2xl font-display font-extrabold leading-none transition group-active:scale-95",
          short ? (lg ? "h-14 px-4 text-4xl tracking-tighter" : "h-9 px-2.5 text-2xl tracking-tighter") : lg ? "h-14 w-14 text-2xl" : "h-9 w-9 text-base",
        )}
      >
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-full w-full object-cover" />
        ) : short ? (
          name
        ) : (
          initials(name)
        )}
      </span>
      {!short || branding.logoUrl ? (
        <span className={cn("font-display font-extrabold tracking-tight", lg ? "text-3xl" : "text-xl")}>{name}</span>
      ) : null}
    </Link>
  );
}
