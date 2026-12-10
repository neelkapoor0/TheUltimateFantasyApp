import type { SlotType } from "@/domain/settings/schema";

/** Shared by server and client components (plain module, not "use client"). */
export const SLOT_SHORT: Record<SlotType, string> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  FLEX: "FLEX",
  SUPERFLEX: "SFLX",
  RB_WR: "R/W",
  WR_TE: "W/T",
  K: "K",
  DST: "D/ST",
  BENCH: "BN",
  IR: "IR",
};

export const STARTER_ORDER: SlotType[] = ["QB", "RB", "WR", "TE", "RB_WR", "WR_TE", "FLEX", "SUPERFLEX", "K", "DST"];
