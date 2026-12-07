/**
 * The fill `*x` in TEXT's format code. It repeats x to fill a column, and TEXT has none, so Excel
 * writes nothing for it (`TEXT(42,"#,##0*-")` is `42`). ja-JP refuses a fill with a wide character
 * (`0*あ`, `@*Ａ`) with #VALUE!. Pure: the code in, the code without its fills (or null) out.
 */

import { type CodeToken, isFillToken, tokensOf } from "./formatSections";
import { halfWidthAscii } from "./widthText";

/** Kana, the CJK ideographs and their compatibility forms, Hangul syllables, and the CJK punctuation block. */
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x3000, 0x303f],
  [0x3040, 0x30ff],
  [0x31f0, 0x31ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0x20000, 0x3134f],
];

/** Whether a fill character is wide: one of WIDE_RANGES, or a full-width ASCII form. The full-width
 *  signs (`￥`) and Greek letters are recorded as accepted, though Shift_JIS writes them in two bytes. */
export function isWideFillCharacter(character: string): boolean {
  const codePoint = character.codePointAt(0) ?? 0;
  return WIDE_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last) || halfWidthAscii(character) !== character;
}

/** Whether each token is a fill outside a bracket. A bracket no reader takes (`[h*x]`, `[Red*é]`) is
 *  left as written, `*` included, for the bracket readers to judge as before. */
function fillsOutsideBrackets(tokens: readonly CodeToken[]): boolean[] {
  const depth = { open: false };
  return tokens.map((token) => {
    if (!token.isLiteral && token.text === "[") depth.open = true;
    if (!token.isLiteral && token.text === "]") depth.open = false;
    return !depth.open && isFillToken(token);
  });
}

/** `code` without its fills, as TEXT reads it; null when a fill holds a wide character. */
export function withoutFills(code: string): string | null {
  const tokens = tokensOf(code);
  const isFill = fillsOutsideBrackets(tokens);
  if (tokens.some((token, index) => isFill[index] === true && isWideFillCharacter(token.text))) return null;
  return tokens
    .filter((_, index) => isFill[index] !== true)
    .map((token) => token.source)
    .join("");
}
