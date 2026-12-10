import { insightsCopy } from "@/copy/insights";
import type { RowInsight } from "@/server/insights";

/** 🔥/🧊 after a player's name. */
export function RowTags({ insight }: { insight: RowInsight | undefined }) {
  if (!insight) return null;
  return (
    <>
      {insight.heat ? (
        <span title={insight.heat === "hot" ? insightsCopy.vibes.hot : insightsCopy.vibes.cold} aria-label={insight.heat === "hot" ? insightsCopy.vibes.hot : insightsCopy.vibes.cold}>
          {insight.heat === "hot" ? "🔥" : "🧊"}
        </span>
      ) : null}
    </>
  );
}

/** "SMASH SPOT" / "BRUTAL" at the start of a row's detail line, only at the extremes. */
export function GradeChip({ insight }: { insight: RowInsight | undefined }) {
  const grade = insight?.grade === "smash" || insight?.grade === "avoid" ? insight.grade : null;
  return (
    <>
      {grade ? (
        <span className={`mr-1 inline-block border px-1 align-[1px] font-mono text-[9px] font-bold leading-tight ${grade === "smash" ? "border-success/60 text-success" : "border-danger/60 text-danger"}`}>
          {insightsCopy.grade[grade]}
        </span>
      ) : null}
    </>
  );
}
