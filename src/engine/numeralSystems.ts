/**
 * The digits a `[$-NN000000]` locale code writes a number in: its top byte names a numeral system
 * (`[$-2000000]0` writes 7 as ٧). Excel reads it from the first section only, and applies it to
 * every number section; quoted text keeps its own digits. Pure: the code in, ten digits out.
 */

const DECIMAL_DIGITS = 10;
const SYSTEM_SHIFT = 2 ** 24;
const SYSTEM_MASK = 0xff;
const LOCALE_CODE = /\[\$[^\]-]*-([0-9a-f]+)\]/i;

const block = (zero: number): string[] => Array.from({ length: DECIMAL_DIGITS }, (_, digit) => String.fromCodePoint(zero + digit));
/** A Unicode digit block whose zero Excel writes as `0`, the block having none it uses. */
const blockWithoutZero = (one: number): string[] => ["0", ...block(one - 1).slice(1)];
const listed = (digits: string): string[] => Array.from(digits);

const FULL_WIDTH = listed("０１２３４５６７８９");
// Each system's digits 0 to 9, as Mac Excel 365 writes them (formulon's locale_tokens goldens).
const SYSTEMS: Record<number, string[]> = {
  0x02: block(0x0660),
  0x03: block(0x06f0),
  0x04: block(0x0966),
  0x05: block(0x09e6),
  0x06: block(0x0a66),
  0x07: block(0x0ae6),
  0x08: block(0x0b66),
  0x09: blockWithoutZero(0x0be7),
  0x0a: block(0x0c66),
  0x0b: block(0x0ce6),
  0x0c: block(0x0d66),
  0x0d: block(0x0e50),
  0x0e: block(0x0ed0),
  0x0f: block(0x0f20),
  0x10: block(0x1040),
  0x11: blockWithoutZero(0x1369),
  0x12: block(0x17e0),
  0x13: block(0x1810),
  0x1b: listed("〇一二三四五六七八九"),
  0x1c: listed("〇壱弐参四伍六七八九"),
  0x1d: FULL_WIDTH,
  0x1e: listed("○一二三四五六七八九"),
  0x1f: listed("零壹贰叁肆伍陆柒捌玖"),
  0x20: FULL_WIDTH,
  0x21: listed("○一二三四五六七八九"),
  0x22: listed("零壹貳參肆伍陸柒捌玖"),
  0x23: FULL_WIDTH,
  // Korean Hanja digits: 六, 參 and 零 are the compatibility ideographs U+F9D1, U+F96B and U+F9B2.
  0x24: listed("０一二三四五\uF9D1七八九"),
  0x25: listed("\uF9B2壹貳\uF96B四伍\uF9D1七八九"),
  0x26: FULL_WIDTH,
  0x27: listed("영일이삼사오육칠팔구"),
};

/** The digits the first section's locale code names, or null for ASCII digits. */
export function numeralDigits(firstSection: string): string[] | null {
  const hex = LOCALE_CODE.exec(firstSection)?.[1];
  if (hex === undefined) return null;
  return SYSTEMS[Math.floor(Number.parseInt(hex, 16) / SYSTEM_SHIFT) & SYSTEM_MASK] ?? null;
}

/** `text` with each ASCII digit written in `digits`. */
export const inNumerals = (text: string, digits: string[] | null): string =>
  digits === null ? text : text.replace(/[0-9]/g, (digit) => digits[Number(digit)] ?? digit);
