/**
 * Writing numbers in the numerals of a `[DBNum1]`–`[DBNum4]` or a locale code's numeral system
 * (numeralStyles.ts): digit by digit (`一二三`), or with place units (`千二百三十四`, `一千○一十`).
 * Pure: digits in, text out.
 */

import type { Numerals, PlaceUnits } from "./numeralStyles";

export type DoubleByteSystem = 1 | 2 | 3 | 4;

const GROUP_SIZE = 4;
const ASCII_DIGIT = /[0-9]/g;

/** Every ASCII digit of `text` in the numerals' script; other characters stay. */
export const digitByDigit = (text: string, numerals: Numerals): string => text.replace(ASCII_DIGIT, (digit) => numerals.digits[Number(digit)] ?? digit);

interface GroupWriting {
  numerals: Numerals;
  units: PlaceUnits;
  /** Whether a zero before the group's first digit is a skipped place (every group but the leading one). */
  marksLeadingZero: boolean;
}

/** One place of a group: its digit and unit, the 1 left out where the numerals leave it out. */
function placeText(digit: string, unit: string, writing: GroupWriting): string {
  const dropsOne = digit === "1" && unit !== "" && !writing.units.writesOneBeforeSmallUnit;
  return `${dropsOne ? "" : (writing.numerals.digits[Number(digit)] ?? digit)}${unit}`;
}

/** One group of up to four digits (most significant first) with its small units; "" for 0000. */
function groupText(group: string, writing: GroupWriting): string {
  const state = { written: false, skipped: false };
  const zero = writing.units.marksSkippedPlaces ? (writing.numerals.digits[0] ?? "0") : "";
  return Array.from(group.padStart(GROUP_SIZE, "0"))
    .map((digit, index) => {
      if (digit === "0") {
        state.skipped ||= state.written || writing.marksLeadingZero;
        return "";
      }
      const mark = state.skipped ? zero : "";
      [state.written, state.skipped] = [true, false];
      return `${mark}${placeText(digit, writing.units.small[GROUP_SIZE - 2 - index] ?? "", writing)}`;
    })
    .join("");
}

/** The groups of four of a digit string, least significant first. */
const groupsOf = (digits: string): string[] =>
  Array.from({ length: Math.ceil(digits.length / GROUP_SIZE) }, (_, index) => {
    const end = digits.length - index * GROUP_SIZE;
    return digits.slice(Math.max(0, end - GROUP_SIZE), end);
  });

/** A whole number written as ASCII digits, with place units (`1402560` is `百四十万二千五百六十`). */
export function withPlaceUnits(digits: string, numerals: Numerals): string {
  const units = numerals.placeUnits;
  if (units === null) return digitByDigit(digits, numerals);
  const groups = groupsOf(digits.replace(/^0+(?=\d)/, ""));
  // Past 京 there is no unit to write: the digits stand one by one rather than lose their place.
  if (groups.length > units.large.length + 1) return digitByDigit(digits, numerals);
  const written = groups
    .map((group, index) => {
      const text = groupText(group, { numerals, units, marksLeadingZero: index < groups.length - 1 });
      return text === "" || index === 0 ? text : `${text}${units.large[index - 1] ?? ""}`;
    })
    .toReversed()
    .join("");
  return written === "" ? (numerals.digits[0] ?? "0") : written;
}

const DOUBLE_BYTE = /\[DBNum([1-4])\]/i;
const QUOTED = /"[^"]*"?|\\./g;
const PLAIN_NUMBER = /^(-?)(\d+)(?:\.(\d+))?$/;
// General under `[DBNum]` writes every digit of the number to Excel's 15 (`一兆二千…百二十三`), not General's 11 characters.
const SIGNIFICANT_DIGITS = 15;
// The largest magnitude recorded under `[DBNum]` General is 1E+15 (`千兆`); past 1E+16 General's own text is kept.
const LARGEST_PLACE_GENERAL = 1e16;

const isSystem = (value: number): value is DoubleByteSystem => value === 1 || value === 2 || value === 3 || value === 4;

/** The `[DBNumN]` a section names (outside its quoted text), or null. */
export function doubleByteSystemOf(section: string): DoubleByteSystem | null {
  const digit = Number(DOUBLE_BYTE.exec(section.replace(QUOTED, ""))?.[1]);
  return isSystem(digit) ? digit : null;
}

/** A field's digits (`09`, `10`, `303`): a padded field below ten digit by digit (`〇九`), else with place units. */
export function fieldNumerals(digits: string, numerals: Numerals): string {
  return digits.length > 1 && digits.startsWith("0") ? digitByDigit(digits, numerals) : withPlaceUnits(digits, numerals);
}

/** The digits General writes a magnitude in under `[DBNum]`, as plain decimal text; null past what plain decimals show. */
export function generalDigits(magnitude: number): string | null {
  if (magnitude >= LARGEST_PLACE_GENERAL) return null;
  const text = String(Number(magnitude.toPrecision(SIGNIFICANT_DIGITS)));
  return PLAIN_NUMBER.test(text) ? text : null;
}

/** A plain decimal (`-1234.5`) as General writes it in numerals: place units, then the decimals digit by digit. */
export function generalNumerals(text: string, numerals: Numerals): string | null {
  const [, sign = "", whole = "", decimals] = PLAIN_NUMBER.exec(text) ?? [];
  if (whole === "") return null;
  const fraction = decimals === undefined ? "" : `.${digitByDigit(decimals, numerals)}`;
  return `${sign}${withPlaceUnits(whole, numerals)}${fraction}`;
}
