/**
 * How a name is spelled, as Excel reads one written without quotes: a LET or LAMBDA name, a sheet's name
 * before `!`, and the run a function's name must not sit inside. Letters of any script, digits, `_` and
 * `.`, not starting with a digit or `.` (`税率`, `é`, `Sheet_1`). Every reader of a name builds on these
 * sources, with the `u` flag; for ASCII text they are `A-Za-z`, `0-9`, `_` and `.`.
 */

/** Letters of any script, digits and `_`, for a character class: what `\w` is for ASCII. */
export const WORD_CHARACTERS = String.raw`\p{L}\p{N}_`;
/** The characters after the first of a name, for a character class. */
export const NAME_CHARACTERS = `${WORD_CHARACTERS}.`;
/** A name, as a regex source. */
export const NAME_SOURCE = String.raw`[\p{L}_][${NAME_CHARACTERS}]*`;

const WHOLE_NAME = new RegExp(`^${NAME_SOURCE}$`, "u");
const NAME_CHARACTER = new RegExp(`^[${NAME_CHARACTERS}]$`, "u");
// A character past the Basic Multilingual Plane (`𠮷`) is two UTF-16 units, a surrogate pair.
const LONGEST_CHARACTER = 2;
const LAST_CHARACTER = /(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S])$/;

/** Whether `text` is spelled as a name, whole: a letter or `_`, then letters, digits, `_` and `.`. */
export const isNameSpelling = (text: string): boolean => WHOLE_NAME.test(text);

/** The whole character that ends just before `at`, a surrogate pair kept together; "" at the start. */
export const characterBefore = (text: string, at: number): string => LAST_CHARACTER.exec(text.slice(Math.max(0, at - LONGEST_CHARACTER), at))?.[0] ?? "";

const SPACE = /\s/;

/** Where the whitespace ending just before `at` starts: `at` itself when none ends there. It reads back over that
 *  whitespace alone, not the text before it. */
export function endBeforeSpaces(text: string, at: number): number {
  const end = { at: Math.min(at, text.length) };
  while (end.at > 0 && SPACE.test(text[end.at - 1] ?? "")) end.at -= 1;
  return end.at;
}

/** The whole character that ends just before `at` once the whitespace there is passed over; "" when there is none. */
export const characterBeforeSpaces = (text: string, at: number): string => characterBefore(text, endBeforeSpaces(text, at));

/** Whether a name character ends just before `at`, so a word starting there is part of a longer name. */
export const followsNameCharacter = (text: string, at: number): boolean => NAME_CHARACTER.test(characterBefore(text, at));

/** Each match of the global `pattern` in `text` that starts a name rather than continuing one: the `SUM(` of
 *  `1+SUM(`, not of `税SUM(`. */
export const matchesStartingNames = (text: string, pattern: RegExp): RegExpMatchArray[] =>
  Array.from(text.matchAll(pattern)).filter((match) => !followsNameCharacter(text, match.index ?? 0));

/** The first match of `pattern` in `text` when it starts a name, or null. */
export function matchStartingName(text: string, pattern: RegExp): RegExpExecArray | null {
  const match = pattern.exec(text);
  return match !== null && !followsNameCharacter(text, match.index) ? match : null;
}
