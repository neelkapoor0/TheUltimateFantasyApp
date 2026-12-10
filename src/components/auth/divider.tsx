import { copy } from "@/copy/en";

export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-faint">
      <span className="h-px flex-1 bg-line" />
      {copy.common.or}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
