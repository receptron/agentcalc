/**
 * The tokens of a wildcard pattern, as Excel reads `~` in each place. SEARCH and SEARCHB: `~` makes the next
 * character literal, whatever it is, and a `~` ending the pattern stands for nothing (`SEARCH("~d","My dear")`
 * is 4, `SEARCH("~","Hello")` is 1). Criteria and the lookups sharing their matcher: `~` escapes only `*` and
 * `?`, and any other `~` is itself (`COUNTIF` of `"~~"` skips a cell holding `~`). Pure: a pattern in, tokens out.
 */

export type WildcardReading = "search" | "criteria";

export interface WildcardToken {
  /** The literal text, or the wildcard itself. */
  text: string;
  isWildcard: boolean;
}

const TOKENS: Readonly<Record<WildcardReading, RegExp>> = {
  search: /~([\s\S]?)|[\s\S]/gu,
  criteria: /~([?*])|[\s\S]/gu,
};
const WILDCARDS: ReadonlySet<string> = new Set(["*", "?"]);

/** The pattern's tokens under `reading`; an escape with nothing after it is no token. */
export function wildcardTokens(pattern: string, reading: WildcardReading): WildcardToken[] {
  return Array.from(pattern.matchAll(TOKENS[reading]), ([token, escaped]) => ({
    text: escaped ?? token,
    isWildcard: WILDCARDS.has(token),
  })).filter((token) => token.text !== "");
}

/** Whether a SEARCH pattern reads as nothing (`""`, `"~"`), so it matches where the search starts. */
export const searchesNothing = (pattern: string): boolean => wildcardTokens(pattern, "search").length === 0;
