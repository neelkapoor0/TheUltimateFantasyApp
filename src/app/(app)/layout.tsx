import { BrandMark } from "@/components/brand-mark";
import { BottomNav } from "@/components/shell/bottom-nav";

/** Signed-in app shell. Pages stream their content inside <Suspense>. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 bg-bg/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-lg items-center px-5">
          <BrandMark href="/home" />
        </div>
        {/* Broadcast rule: a thin accent line that fades out at both ends. */}
        <div aria-hidden className="h-px bg-[linear-gradient(90deg,transparent,var(--accent)_20%,var(--color-live)_80%,transparent)] opacity-60" />
      </header>
      <main className="mx-auto w-full max-w-lg px-5 pb-28 pt-6">{children}</main>
      <BottomNav />
    </div>
  );
}
