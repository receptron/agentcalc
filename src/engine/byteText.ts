/**
 * Text measured in bytes, as Excel's B functions measure it with a double-byte language as the default:
 * a double-byte character is two bytes, any other counts as LEN counts it. A cut through a double-byte
 * character keeps a space for the half inside the count, as LibreOffice does. Pure.
 */

const SINGLE_BYTE_LIMIT = 0x80;
const DOUBLE_BYTE = 2;
const CUT_FILLER = " ";

/** Code point ranges LibreOffice's IsDBCS reads as double-byte: Hangul, the CJK blocks, kana and the
 *  full-width forms (not the half-width katakana and Hangul between them). */
const CJK_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x11ff],
  [0x2e80, 0x2fff],
  [0x3000, 0x303f],
  [0x3040, 0x31ff],
  [0x3200, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x3134f],
];

/** Shift_JIS lead bytes and the trail bytes after them, as code page 932 writes a double-byte character. */
const LEAD_RANGES: readonly (readonly [number, number])[] = [
  [0x81, 0x9f],
  [0xe0, 0xfc],
];
const TRAIL_FIRST = 0x40;
const TRAIL_LAST = 0xfc;
const TRAIL_GAP = 0x7f;

const inclusiveRange = ([first, last]: readonly [number, number]): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

/** The character a Shift_JIS byte pair decodes to, or null for a pair that is no character. */
function decodedPair(decoder: TextDecoder, lead: number, trail: number): string | null {
  try {
    return decoder.decode(new Uint8Array([lead, trail]));
  } catch {
    return null;
  }
}

/** Every character Shift_JIS writes in two bytes; empty where the runtime has no Shift_JIS decoder. */
function shiftJisDoubleBytes(): ReadonlySet<string> {
  try {
    const decoder = new TextDecoder("shift_jis", { fatal: true });
    const trails = inclusiveRange([TRAIL_FIRST, TRAIL_LAST]).filter((trail) => trail !== TRAIL_GAP);
    const leads = LEAD_RANGES.flatMap(inclusiveRange);
    return new Set(leads.flatMap((lead) => trails.map((trail) => decodedPair(decoder, lead, trail))).filter((each) => each !== null));
  } catch {
    return new Set();
  }
}

const cache: { doubleBytes?: ReadonlySet<string> } = {};
const doubleBytes = (): ReadonlySet<string> => (cache.doubleBytes ??= shiftJisDoubleBytes());

const inCjkBlock = (codePoint: number): boolean => CJK_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last);

/** Whether one character (one code point) is double-byte. */
function isDoubleByte(character: string): boolean {
  const codePoint = character.codePointAt(0) ?? 0;
  return codePoint >= SINGLE_BYTE_LIMIT && (inCjkBlock(codePoint) || doubleBytes().has(character));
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
  const fit = characters.reduce(
    (sum, { bytes }) => (sum.open && sum.bytes + bytes <= count ? { bytes: sum.bytes + bytes, taken: sum.taken + 1, open: true } : { ...sum, open: false }),
    { bytes: 0, taken: 0, open: true },
  );
  const kept = characters.slice(0, fit.taken).map(({ character }) => character);
  return { kept, leftOver: Math.min(count, byteLengthOf(characters)) - fit.bytes };
}

const byteLengthOf = (characters: readonly Measured[]): number => characters.reduce((sum, { bytes }) => sum + bytes, 0);

/** The first `count` bytes; `count` is a whole number of at least 0. */
export function leftBytes(text: string, count: number): string {
  const { kept, leftOver } = fitting(measured(text), count);
  return kept.join("") + CUT_FILLER.repeat(leftOver);
}

/** The last `count` bytes; `count` is a whole number of at least 0. */
export function rightBytes(text: string, count: number): string {
  const { kept, leftOver } = fitting(measured(text).reverse(), count);
  return CUT_FILLER.repeat(leftOver) + kept.reverse().join("");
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
  const places = measured(text).reduce<{ byte: number; index: number }[]>(
    (found, { character, bytes }) => {
      const last = found.at(-1) ?? { byte: 1, index: 0 };
      return [...found, { byte: last.byte + bytes, index: last.index + character.length }];
    },
    [{ byte: 1, index: 0 }],
  );
  return places.find(({ byte }) => byte >= start)?.index ?? null;
}

/** The 1-based byte position of the 1-based UTF-16 `position` in `text`. */
export const bytePositionOf = (text: string, position: number): number => byteLength(text.slice(0, position - 1)) + 1;
