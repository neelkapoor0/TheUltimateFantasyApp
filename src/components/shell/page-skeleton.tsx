/** Placeholder shown while a page's signed-in content streams in. */
export function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-8 w-40 rounded-xl bg-surface-2" />
      <div className="h-32 rounded-[var(--radius-card)] bg-surface" />
      <div className="h-24 rounded-[var(--radius-card)] bg-surface" />
    </div>
  );
}
