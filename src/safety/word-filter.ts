import {
  DataSet,
  RegExpMatcher,
  englishDataset,
  englishRecommendedTransformers,
  parseRawPattern,
} from "obscenity";

/**
 * Word filter for anything users type that others will see: chat, comments,
 * league and team names, challenge text, and AI output before it is posted.
 *
 * Built on `obscenity`, which catches common obfuscations (l33t speak,
 * repeated letters, look-alike Unicode). No filter is perfect, so this is one
 * layer alongside reporting and commissioner moderation.
 */

export interface FilterResult {
  ok: boolean;
  /** How many blocked words were found. We never echo the words back. */
  matchCount: number;
}

/** Custom words are plain words or phrases: letters, digits and spaces only. */
export function normalizeCustomWord(word: string): string | null {
  const cleaned = word.toLowerCase().trim().replace(/\s+/g, " ");
  if (cleaned.length < 2 || cleaned.length > 40) return null;
  if (!/^[\p{L}\p{N} ]+$/u.test(cleaned)) return null;
  return cleaned;
}

const defaultMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers,
});

const matcherCache = new Map<string, RegExpMatcher>();

function matcherFor(extraWords: readonly string[]): RegExpMatcher {
  const words = [...new Set(extraWords.map(normalizeCustomWord).filter((w): w is string => !!w))].sort();
  if (words.length === 0) return defaultMatcher;
  const key = words.join("\n");
  const cached = matcherCache.get(key);
  if (cached) return cached;

  const dataset = new DataSet<{ originalWord: string }>().addAll(englishDataset);
  for (const word of words) {
    // Word boundaries (|...|) so a custom word doesn't flag longer innocent words.
    dataset.addPhrase((phrase) =>
      phrase.setMetadata({ originalWord: word }).addPattern(parseRawPattern(`|${word}|`)),
    );
  }
  const matcher = new RegExpMatcher({ ...dataset.build(), ...englishRecommendedTransformers });
  if (matcherCache.size > 50) matcherCache.clear();
  matcherCache.set(key, matcher);
  return matcher;
}

export function checkText(text: string, extraWords: readonly string[] = []): FilterResult {
  const matches = matcherFor(extraWords).getAllMatches(text);
  return { ok: matches.length === 0, matchCount: matches.length };
}

export function isClean(text: string, extraWords: readonly string[] = []): boolean {
  return checkText(text, extraWords).ok;
}
