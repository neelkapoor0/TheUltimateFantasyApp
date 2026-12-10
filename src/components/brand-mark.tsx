import Link from "next/link";
import { getBranding } from "@/server/branding";
import { cn } from "@/lib/cn";

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0][0]).toUpperCase();
}

/**
 * The instance's mark: an accent block with a hard shadow. Short names (like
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
          "hard inline-flex -rotate-2 items-center justify-center bg-accent font-display font-black uppercase leading-none text-accent-contrast transition group-active:translate-x-[3px] group-active:translate-y-[3px] group-active:shadow-none",
          short ? (lg ? "h-14 px-3 text-4xl tracking-tight" : "h-9 px-2 text-2xl tracking-tight") : lg ? "h-14 w-14 text-2xl" : "h-9 w-9 text-base",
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
        <span className={cn("font-display font-black uppercase tracking-tight", lg ? "text-3xl" : "text-xl")}>{name}</span>
      ) : null}
    </Link>
  );
}
