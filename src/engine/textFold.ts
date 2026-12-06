/**
 * Excel folds text character by character where its lookups match and where a wildcard pattern is
 * read: case, width, hiragana against katakana, small kana and one-character compatibility forms
 * (①, ², Ⅰ) are folded, but a character never becomes two (ß is not ss, ĳ is not ij) and two never
 * become one (ｶﾞ is not ガ). The comparison `=` uses folds further (textCollation.ts).
 */

const LAST_C0_BEFORE_TAB = 0x08;
const FIRST_C0_AFTER_CR = 0x0e;
const LAST_C0 = 0x1f;
const DELETE = 0x7f;

/** The C0 controls other than the whitespace ones, and DEL: text comparison passes over them. */
export function isIgnoredControl(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code <= LAST_C0_BEFORE_TAB || (code >= FIRST_C0_AFTER_CR && code <= LAST_C0) || code === DELETE;
}

const FIRST_HIRAGANA = 0x3041;
const LAST_HIRAGANA = 0x3096;
const HIRAGANA_ITERATION_MARK = 0x309d;
const HIRAGANA_TO_KATAKANA = 0x60;
// Each small katakana and the large one it folds to.
const LARGE_KANA = new Map(
  Array.from("ァアィイゥウェエォオッツャヤュユョヨヮワヵカヶケ".match(/../gu) ?? [], (pair): [string, string] => [pair.charAt(0), pair.charAt(1)]),
);

/** A kana as Excel compares it: hiragana as katakana, small kana as large; any other character as it is. */
export function foldedKana(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  const isHiragana = (code >= FIRST_HIRAGANA && code <= LAST_HIRAGANA) || code === HIRAGANA_ITERATION_MARK;
  const katakana = isHiragana ? String.fromCodePoint(code + HIRAGANA_TO_KATAKANA) : character;
  return LARGE_KANA.get(katakana) ?? katakana;
}

const isOneCharacter = (text: string): boolean => Array.from(text).length === 1;
const FINAL_SIGMA = "ς";
const SIGMA = "σ";

/** One character folded, as one character: its compatibility form and its lower case, each where it
 *  is a single character, then its kana fold; the final sigma as σ. */
function foldedCharacter(character: string): string {
  const compatible = character.normalize("NFKC");
  const base = isOneCharacter(compatible) ? compatible : character;
  const lower = base.toLowerCase();
  const folded = foldedKana(isOneCharacter(lower) ? lower : base);
  return folded === FINAL_SIGMA ? SIGMA : folded;
}

/** The text folded character by character: one character of the composed text gives one, or none
 *  for a control character passed over. */
export const characterFold = (text: string): string =>
  Array.from(text.normalize("NFC"))
    .filter((character) => !isIgnoredControl(character))
    .map(foldedCharacter)
    .join("");

/** The text folded character by character, then composed, so a half-width kana and its voiced mark
 *  are one character (ｶﾞ is ガ): a criteria's wildcard pattern is read this way. */
export const composedCharacterFold = (text: string): string => characterFold(text).normalize("NFC");

// One pattern token: `~x` (an escaped character) or any single character. A trailing `~` has
// nothing to escape and stands for itself.
const PATTERN_TOKEN = /~([\s\S])|[\s\S]/gu;
const REGEXP_SYNTAX = /[\\^$.*+?()[\]{}|/]/gu;

/** Whether a pattern holds a `*` or `?` that no `~` escapes. */
export const hasWildcard = (pattern: string): boolean => Array.from(pattern.matchAll(PATTERN_TOKEN)).some(([token]) => token === "*" || token === "?");

/** The pattern with each `~` escape read as the character it escapes. */
export const unescapedPattern = (pattern: string): string => Array.from(pattern.matchAll(PATTERN_TOKEN), ([token, escaped]) => escaped ?? token).join("");

const literalSource = (literal: readonly string[], fold: (text: string) => string): string => fold(literal.join("")).replace(REGEXP_SYNTAX, String.raw`\$&`);

/** The pattern as a regular expression's source over folded text: each literal run folded, `*` any
 *  run of characters and `?` one. */
function patternSource(pattern: string, fold: (text: string) => string): string {
  const parts: string[] = [];
  const literal: string[] = [];
  Array.from(pattern.matchAll(PATTERN_TOKEN)).forEach(([token, escaped]) => {
    if (escaped !== undefined || (token !== "*" && token !== "?")) {
      literal.push(escaped ?? token);
      return;
    }
    parts.push(literalSource(literal, fold), token === "*" ? ".*" : ".");
    literal.length = 0;
  });
  parts.push(literalSource(literal, fold));
  return parts.join("");
}

/** A matcher of the texts the wildcard pattern matches once both are folded by `fold`. Not a Unicode
 *  pattern: Excel's `?` matches one UTF-16 unit, so an emoji takes `??` (`COUNTIF(A1,"?")` skips "😀"). */
export function wildcardMatcher(pattern: string, fold: (text: string) => string): (text: string) => boolean {
  const regex = new RegExp(`^${patternSource(pattern, fold)}$`, "s");
  return (text) => regex.test(fold(text));
}
