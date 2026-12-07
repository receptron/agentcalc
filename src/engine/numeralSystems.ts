/**
 * The digits a `[$-NN000000]` locale code writes a number in: its top byte names a numeral system
 * (`[$-2000000]0` writes 7 as ٧). Excel reads it from the first section only, and applies it to
 * every section; quoted text keeps its own digits. Systems 0x1B–0x27 are the `[DBNum]` numerals of
 * ja-JP, zh-CN, zh-TW and ko-KR, and write place units where those do. Pure: the code in, numerals out.
 */

import { styleOfSystem, type Numerals } from "./numeralStyles";

const DECIMAL_DIGITS = 10;
const SYSTEM_SHIFT = 2 ** 24;
const SYSTEM_MASK = 0xff;
const LOCALE_CODE = /\[\$[^\]-]*-([0-9a-f]+)\]/i;

const block = (zero: number): string[] => Array.from({ length: DECIMAL_DIGITS }, (_, digit) => String.fromCodePoint(zero + digit));
/** A Unicode digit block whose zero Excel writes as `0`, the block having none it uses. */
const blockWithoutZero = (one: number): string[] => ["0", ...block(one - 1).slice(1)];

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
};

/** The numerals the first section's locale code names, or null for ASCII digits. */
export function numeralSystemOf(firstSection: string): Numerals | null {
  const hex = LOCALE_CODE.exec(firstSection)?.[1];
  if (hex === undefined) return null;
  const system = Math.floor(Number.parseInt(hex, 16) / SYSTEM_SHIFT) & SYSTEM_MASK;
  const digits = SYSTEMS[system];
  return digits ? { digits, placeUnits: null, writesClockFieldDigits: false } : (styleOfSystem(system) ?? null);
}
