"use client";

import { useState } from "react";
import { AVATAR_COLORS, AVATAR_EMOJIS } from "@/lib/avatars";
import { copy } from "@/copy/en";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/cn";

/** Pick a preset emoji and color. Submits as avatarEmoji / avatarColor. */
export function AvatarPicker({
  defaultEmoji,
  defaultColor,
  emojiName = "avatarEmoji",
  colorName = "avatarColor",
  emojiLabel = copy.onboarding.avatar,
  colorLabel = copy.onboarding.color,
  previewSize = 88,
}: {
  defaultEmoji: string;
  defaultColor: string;
  emojiName?: string;
  colorName?: string;
  emojiLabel?: string;
  colorLabel?: string;
  previewSize?: number;
}) {
  const [emoji, setEmoji] = useState(defaultEmoji);
  const [color, setColor] = useState(defaultColor);

  return (
    <div className="space-y-4">
      <input type="hidden" name={emojiName} value={emoji} />
      <input type="hidden" name={colorName} value={color} />
      <div className="flex justify-center">
        <Avatar emoji={emoji} color={color} size={previewSize} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">{emojiLabel}</legend>
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-10">
          {AVATAR_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={e}
              aria-pressed={e === emoji}
              onClick={() => setEmoji(e)}
              className={cn(
                "flex aspect-square items-center justify-center rounded-xl bg-surface-2 text-2xl transition",
                e === emoji ? "ring-2 ring-accent" : "hover:bg-surface-3",
              )}
            >
              {e}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">{colorLabel}</legend>
        <div className="flex flex-wrap gap-2">
          {AVATAR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
              className={cn("h-9 w-9 rounded-full transition", c === color ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : "")}
              style={{ background: c }}
            />
          ))}
        </div>
      </fieldset>
    </div>
  );
}
