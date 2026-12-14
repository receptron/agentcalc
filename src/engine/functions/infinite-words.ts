/** The words a bound or a limit may be written as for an infinity, in any case and spacing. Pure. */

// A Map, not an object literal: a word looked up by the user's text must not find "constructor" or "__proto__".
const INFINITE_WORDS: ReadonlyMap<string, number> = new Map([
  ["inf", Infinity],
  ["+inf", Infinity],
  ["-inf", -Infinity],
]);

/** The infinity `text` names ("inf", "+inf", "-inf"), or undefined for any other text. */
export const infiniteWord = (text: string): number | undefined => INFINITE_WORDS.get(text.trim().toLowerCase());
