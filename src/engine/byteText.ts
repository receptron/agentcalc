/**
 * Text measured in bytes, as Mac Excel's B functions measure it with Japanese as the default language:
 * a BMP character takes the width Mac ja-JP's LENB gives it (lenbWidths.ts), one or two bytes; a
 * character past the BMP in the CJK extension planes is two, any other one byte for each UTF-16 unit it
 * takes (an emoji is two, though LEN counts it as one character). A cut through a double-byte
 * character keeps a space for the half inside the count, as LibreOffice does. Pure.
 */

import { MAC_JA_LENB_TOGGLES } from "./lenbWidths";
import { runningTotals } from "./runningTotals";

const DOUBLE_BYTE = 2;
const CUT_FILLER = " ";
const FIRST_ASTRAL = 0x10000;
const CJK_EXTENSION_FIRST = 0x20000;
const CJK_EXTENSION_LAST = 0x3134f;

/** How many toggles stand at or below the code point: an odd count means width 2. */
function togglesUpTo(codePoint: number): number {
  const bounds = { low: 0, high: MAC_JA_LENB_TOGGLES.length };
  while (bounds.low < bounds.high) {
    const middle = Math.floor((bounds.low + bounds.high) / 2);
    if ((MAC_JA_LENB_TOGGLES[middle] ?? Infinity) <= codePoint) bounds.low = middle + 1;
    else bounds.high = middle;
  }
  return bounds.low;
}

const isOdd = (count: number): boolean => count % 2 === 1;

/** Whether one character (one code point) is double-byte. */
function isDoubleByte(character: string): boolean {
  const codePoint = character.codePointAt(0) ?? 0;
  if (codePoint >= FIRST_ASTRAL) return codePoint >= CJK_EXTENSION_FIRST && codePoint <= CJK_EXTENSION_LAST;
  return isOdd(togglesUpTo(codePoint));
}

/** The bytes one character (one code point) counts: two for a double-byte one, else as LEN counts it. */
export const characterBytes = (character: string): number => (isDoubleByte(character) ? DOUBLE_BYTE : character.length);

interface Measured {
  character: string;
  bytes: number;
}

/** The text in the pieces a cut keeps or drops whole: a double-byte character (two bytes), and every
 *  other UTF-16 unit (one byte), so the rest is cut where LEFT, MID and REPLACE cut it. */
const measured = (text: string): Measured[] =>
  Array.from(text).flatMap((character) =>
    isDoubleByte(character)
      ? [{ character, bytes: DOUBLE_BYTE }]
      : Array.from({ length: character.length }, (_, unit) => ({ character: character.charAt(unit), bytes: 1 })),
  );

export const byteLength = (text: string): number => byteLengthOf(measured(text));

/** The characters that fit in `count` bytes from the start, and the bytes left over inside the next one. */
function fitting(characters: Measured[], count: number): { kept: string[]; leftOver: number } {
  const ends = runningTotals(characters.map(({ bytes }) => bytes));
  const firstOver = ends.findIndex((end) => !(end <= count));
  const taken = firstOver < 0 ? characters.length : firstOver;
  const kept = characters.slice(0, taken).map(({ character }) => character);
  return { kept, leftOver: Math.min(count, byteLengthOf(characters)) - (ends[taken - 1] ?? 0) };
}

const byteLengthOf = (characters: readonly Measured[]): number => characters.reduce((sum, { bytes }) => sum + bytes, 0);

/** The first `count` bytes; `count` is a whole number of at least 0. */
export function leftBytes(text: string, count: number): string {
  const { kept, leftOver } = fitting(measured(text), count);
  return kept.join("") + CUT_FILLER.repeat(leftOver);
}

/** The last `count` bytes; `count` is a whole number of at least 0. */
export function rightBytes(text: string, count: number): string {
  const { kept, leftOver } = fitting(measured(text).toReversed(), count);
  return CUT_FILLER.repeat(leftOver) + kept.toReversed().join("");
}

/** `count` bytes from the 1-based byte `start`; both are whole numbers, `start` at least 1. */
export function midBytes(text: string, start: number, count: number): string {
  const available = byteLength(text) - (start - 1);
  if (available <= 0) return "";
  const taken = Math.min(count, available);
  return rightBytes(leftBytes(text, start - 1 + taken), taken);
}

/** `text` with `count` bytes from the 1-based byte `start` replaced by `replacement`. */
export function replaceBytes(text: string, start: number, count: number, replacement: string): string {
  const following = Math.max(0, byteLength(text) - (start - 1 + count));
  return leftBytes(text, start - 1) + replacement + rightBytes(text, following);
}

/** The 0-based UTF-16 index of the first character starting at or after the 1-based byte `start`, or
 *  null when `start` is past the end of the text and one past it. */
export function indexAtByte(text: string, start: number): number | null {
  const place = { byte: 1, index: 0 };
  const reached = measured(text).some(({ character, bytes }) => {
    if (place.byte >= start) return true;
    place.byte += bytes;
    place.index += character.length;
    return false;
  });
  return reached || place.byte >= start ? place.index : null;
}

/** The 1-based byte position of the 1-based UTF-16 `position` in `text`. */
export const bytePositionOf = (text: string, position: number): number => byteLength(text.slice(0, position - 1)) + 1;
