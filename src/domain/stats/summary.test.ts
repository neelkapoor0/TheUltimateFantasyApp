import { describe, expect, it } from "vitest";
import { summarizeLine } from "./summary";

describe("summarizeLine", () => {
  it("formats each position the way a box score would", () => {
    expect(summarizeLine({ pass_cmp: 22, pass_att: 31, pass_yd: 268, pass_td: 2, pass_int: 1, rush_att: 4, rush_yd: 34 }, "QB")).toBe("22/31, 268 yd, 2 TD, 1 INT · 4-34 rush");
    expect(summarizeLine({ rush_att: 18, rush_yd: 96, rush_td: 1, rec: 3, rec_yd: 21, rec_tgt: 4 }, "RB")).toBe("18-96-1 rush · 3-21 rec (4 tgt)");
    expect(summarizeLine({ rec: 6, rec_yd: 88, rec_td: 1, rec_tgt: 9 }, "WR")).toBe("6-88-1 rec (9 tgt)");
    expect(summarizeLine({ fg_0_39: 1, fg_50_59: 1, fg_miss: 1, pat_made: 3 }, "K")).toBe("2/3 FG · 3/3 XP");
    expect(summarizeLine({ dst_sack: 1, dst_int: 2, dst_pts_allowed: 0 }, "DST")).toBe("1 sack · 2 INT · 0 PA");
  });

  it("notes return TDs and lost fumbles, and handles empty lines", () => {
    expect(summarizeLine({ rec: 1, rec_yd: 5, ret_td: 1, fum_lost: 1 }, "WR")).toBe("1-5 rec · 1 return TD · 1 fum lost");
    expect(summarizeLine({}, "WR")).toBe("—");
  });
});
