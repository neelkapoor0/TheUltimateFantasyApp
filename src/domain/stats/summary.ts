import type { StatLine } from "@/domain/scoring/engine";

const n = (s: StatLine, k: keyof StatLine) => Math.round(s[k] ?? 0);
const plural = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;

/** A box-score line in a few characters: "22/31, 268 yd, 2 TD · 34 rush", "18-96-1 · 3-21 rec". */
export function summarizeLine(s: StatLine, position: string): string {
  const parts: string[] = [];
  const rush = () => {
    if (n(s, "rush_att") || n(s, "rush_yd")) parts.push(`${n(s, "rush_att")}-${n(s, "rush_yd")}${n(s, "rush_td") ? `-${n(s, "rush_td")}` : ""} rush`);
  };
  const rec = () => {
    if (n(s, "rec") || n(s, "rec_tgt")) parts.push(`${n(s, "rec")}-${n(s, "rec_yd")}${n(s, "rec_td") ? `-${n(s, "rec_td")}` : ""} rec${n(s, "rec_tgt") ? ` (${n(s, "rec_tgt")} tgt)` : ""}`);
  };
  switch (position) {
    case "QB": {
      const pass = [`${n(s, "pass_cmp")}/${n(s, "pass_att")}`, `${n(s, "pass_yd")} yd`];
      if (n(s, "pass_td")) pass.push(`${n(s, "pass_td")} TD`);
      if (n(s, "pass_int")) pass.push(`${n(s, "pass_int")} INT`);
      parts.push(pass.join(", "));
      rush();
      break;
    }
    case "RB":
      rush();
      rec();
      break;
    case "WR":
    case "TE":
      rec();
      rush();
      break;
    case "K": {
      const made = n(s, "fg_0_39") + n(s, "fg_40_49") + n(s, "fg_50_59") + n(s, "fg_60p");
      parts.push(`${made}/${made + n(s, "fg_miss")} FG`, `${n(s, "pat_made")}/${n(s, "pat_made") + n(s, "pat_miss")} XP`);
      break;
    }
    case "DST": {
      if (n(s, "dst_sack")) parts.push(plural(n(s, "dst_sack"), "sack"));
      if (n(s, "dst_int")) parts.push(`${n(s, "dst_int")} INT`);
      if (n(s, "dst_fum_rec")) parts.push(`${n(s, "dst_fum_rec")} FR`);
      if (n(s, "dst_td")) parts.push(`${n(s, "dst_td")} TD`);
      if (s.dst_pts_allowed !== undefined) parts.push(`${n(s, "dst_pts_allowed")} PA`);
      break;
    }
  }
  const extra: string[] = [];
  if (n(s, "ret_td")) extra.push(`${n(s, "ret_td")} return TD`);
  if (n(s, "fum_lost")) extra.push(`${n(s, "fum_lost")} fum lost`);
  return [...parts, ...extra].join(" · ") || "—";
}
