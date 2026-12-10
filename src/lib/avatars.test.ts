import { describe, expect, it } from "vitest";
import { SHARE_EMOJI } from "@/server/share-emoji";
import { AVATAR_EMOJIS } from "./avatars";

describe("preset emoji", () => {
  it("are all bundled for the share images (run scripts/gen-share-emoji.ts after changing them)", () => {
    expect(Object.keys(SHARE_EMOJI).sort()).toEqual([...AVATAR_EMOJIS].sort());
    for (const src of Object.values(SHARE_EMOJI)) expect(src).toMatch(/^data:image\/svg\+xml;base64,/);
  });
});
