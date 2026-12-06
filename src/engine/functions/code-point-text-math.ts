/**
 * How LEN, LEFT, RIGHT, MID, REPLACE, FIND and SEARCH count characters: one per code point, so a
 * character outside the BMP (an emoji, a CJK Extension B ideograph) is one character, though a
 * JavaScript string holds it as two UTF-16 units. Mac and Windows Excel 365 both count this way.
 * A lone surrogate is one character, and a combining mark is a character of its own.
 */

const SURROGATE = /[\uD800-\uDFFF]/;
const HIGH_SURROGATE = /^[\uD800-\uDBFF]$/;
const LOW_SURROGATE = /^[\uDC00-\uDFFF]$/;
const BMP_RUN = /[^\u{10000}-\u{10FFFF}]+/gu;

/** The number of characters in the text. */
export const characterLength = (text: string): number => (SURROGATE.test(text) ? Array.from(text).length : text.length);

/** The UTF-16 offset where the 0-based character `index` starts. Past the end, offsets go on one unit
 *  per character, and an index before the text (or not a number) is kept, so a caller's own range
 *  checks read the offset as they read the index. */
export function unitOffsetOfCharacter(text: string, index: number): number {
  if (!SURROGATE.test(text) || !(index > 0)) return index;
  const characters = Array.from(text);
  if (index >= characters.length) return text.length + index - characters.length;
  return characters.slice(0, index).join("").length;
}

/** Whether the UTF-16 offset falls between the two halves of a surrogate pair. */
const splitsPair = (text: string, offset: number): boolean => HIGH_SURROGATE.test(text.charAt(offset - 1)) && LOW_SURROGATE.test(text.charAt(offset));

/** The 0-based index of the character the UTF-16 offset falls in: the pair's own index for an offset
 *  between its two halves, the character count for the end of the text. */
export function characterIndexOfUnit(text: string, offset: number): number {
  const before = characterLength(text.slice(0, offset));
  return splitsPair(text, offset) ? before - 1 : before;
}

/** The first `count` characters. */
export const leftCharacters = (text: string, count: number): string => text.slice(0, unitOffsetOfCharacter(text, count));

/** The last `count` characters. */
export const rightCharacters = (text: string, count: number): string => text.slice(unitOffsetOfCharacter(text, Math.max(characterLength(text) - count, 0)));

/** `count` characters from the 0-based character `from`. */
export const midCharacters = (text: string, from: number, count: number): string =>
  text.slice(unitOffsetOfCharacter(text, from), unitOffsetOfCharacter(text, from + count));

/** The text with `count` characters from the 0-based character `from` replaced by `replacement`. */
export const replaceCharacters = (text: string, from: number, count: number, replacement: string): string =>
  [text.slice(0, unitOffsetOfCharacter(text, from)), replacement, text.slice(unitOffsetOfCharacter(text, from + count))].join("");

/** The text case-mapped by `map` except its characters outside the BMP, which Excel's UPPER and LOWER
 *  leave as they are (`LOWER("𐐀")` is "𐐀"). */
export const caseMappedInsideBmp = (text: string, map: (run: string) => string): string => text.replace(BMP_RUN, (run) => map(run));
