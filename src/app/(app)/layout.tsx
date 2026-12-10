import { BrandMark } from "@/components/brand-mark";
import { BottomNav } from "@/components/shell/bottom-nav";

/** Signed-in app shell. Pages stream their content inside <Suspense>. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-5">
          <BrandMark href="/home" />
        </div>
      </header>
      <main className="mx-auto w-full max-w-lg px-5 pb-28 pt-6">{children}</main>
      <BottomNav />
    </div>
  );
}
