/**
 * Which letters in a format code are text. Excel prints a letter that is no format token as it
 * stands (`TEXT(5,"x")` is `x`); the letters some locale reads as a token stay codes.
 */

// Date and time parts, the meridiem's A, the era and year letters (`e`, `g`, `b`, `r`), the refused
// `n`, and the exponent's E: each is a code in en-US or ja-JP, or in both.
const CODE_LETTER = /^[abdeghmnrsy]$/i;
// Full-width Latin letters: en-US reads `ｙｙｙｙ` as a year code, ja-JP as the ASCII one, so neither is text here.
const FULL_WIDTH_LATIN = /^[Ａ-Ｚａ-ｚ]$/u;
const LETTER = /^\p{L}$/u;
// `a` and `aa` are text; from `aaa` on, the run names the weekday in ja-JP.
const LONGEST_TEXT_A_RUN = 2;

const aRunLength = (code: string, start: number): number => {
  const rest = Array.from(code.slice(start).toLowerCase());
  const end = rest.findIndex((char) => char !== "a");
  return end === -1 ? rest.length : end;
};

/** How many UTF-16 units from `start` are letters printed as text: 0 for a code letter or a non-letter. */
export function textLetterRun(code: string, start: number): number {
  const codePoint = code.codePointAt(start);
  const char = codePoint === undefined ? "" : String.fromCodePoint(codePoint);
  if (char.toLowerCase() === "a") {
    const run = aRunLength(code, start);
    return run <= LONGEST_TEXT_A_RUN ? run : 0;
  }
  return LETTER.test(char) && !CODE_LETTER.test(char) && !FULL_WIDTH_LATIN.test(char) ? char.length : 0;
}
