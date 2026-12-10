/** Built-in avatars and colors. People pick from these instead of uploading photos. */
export const AVATAR_EMOJIS = [
  "🏈", "🔥", "⚡", "🐐", "🦅", "🐻", "🦁", "🐯", "🐺", "🦈",
  "🐊", "🐉", "🦬", "🐴", "🐬", "🦖", "👽", "🤖", "👑", "💎",
  "🚀", "🌪️", "🧊", "🎯", "🏆", "🍕", "🌮", "😎", "🥶", "🤠",
] as const;

export const AVATAR_COLORS = [
  "#334155", "#ef4444", "#f97316", "#f59e0b", "#84cc16", "#22c55e",
  "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1", "#8b5cf6", "#d946ef",
  "#ec4899", "#78716c",
] as const;

export function isPresetEmoji(value: string): boolean {
  return (AVATAR_EMOJIS as readonly string[]).includes(value);
}

export function isPresetColor(value: string): boolean {
  return (AVATAR_COLORS as readonly string[]).includes(value);
}
