/**
 * A number as Excel's General display format writes it, which is what `TEXT(x,"General")` answers:
 * narrower than the 15 digits `&` writes (generalNumberText.ts). Pure.
 */

import { writesNoDigits } from "./subnormalText";
import { atFifteenDigits } from "./fifteenDigits";

// General shows a number in at most 11 characters, the sign not counted.
const DISPLAY_WIDTH = 11;
// In scientific form it keeps at most 6 significant digits: 1.23457E+11.
const SCIENTIFIC_DIGITS = 6;
// From an exponent of 99 in size, Excel leaves room for a three-digit exponent and keeps one digit
// fewer, at E-99 too: 1.2346E+99. Its coercion drops a digit at the same point (generalNumberText.ts).
const SHORT_EXPONENT_FROM = 99;
const EXPONENT_DIGITS = 2;
// Below this the decimal form is taken only when it is exact: 1.0000001E-05 is 1E-05, 1.2345E-05 is 0.000012345.
const EXACT_DECIMAL_BELOW = 1e-4;
const TRAILING_FRACTION_ZEROS = /\.?0+$/;

const withoutTrailingZeros = (text: string): string => (text.includes(".") ? text.replace(TRAILING_FRACTION_ZEROS, "") : text);

/** The significant digits General keeps for `magnitude` (finite, above 0) in scientific form. Rounding
 *  across E±99 lands on a power of ten, written alike with either count. */
const scientificDigits = (magnitude: number): number =>
  Math.abs(Math.floor(Math.log10(magnitude))) >= SHORT_EXPONENT_FROM ? SCIENTIFIC_DIGITS - 1 : SCIENTIFIC_DIGITS;

/** `magnitude` (finite, above 0) in scientific form: `1.23457E+11`, `2.5E-09`, `1.2346E+99`. */
function scientificText(magnitude: number): string {
  const [mantissa = "0", exponentText = "0"] = magnitude.toExponential(scientificDigits(magnitude) - 1).split("e");
  const exponent = Number(exponentText);
  const sign = exponent < 0 ? "-" : "+";
  return `${withoutTrailingZeros(mantissa)}E${sign}${String(Math.abs(exponent)).padStart(EXPONENT_DIGITS, "0")}`;
}

/** `magnitude` (finite, above 0) in decimal form rounded to the display width; null when its whole
 *  part alone is wider. */
function decimalText(magnitude: number): string | null {
  const wholeDigits = magnitude < 1 ? 1 : Math.floor(Math.log10(magnitude)) + 1;
  if (wholeDigits > DISPLAY_WIDTH) return null;
  const decimalPlaces = Math.max(0, DISPLAY_WIDTH - 1 - wholeDigits);
  const text = withoutTrailingZeros(magnitude.toFixed(decimalPlaces));
  return text.length > DISPLAY_WIDTH ? null : text;
}

/** The form nearer `magnitude`: decimal when it is at least as near as scientific, and not 0; below
 *  1E-04, decimal only when it writes the 15-digit value exactly. */
function nearerForm(magnitude: number): string {
  const decimal = decimalText(magnitude);
  const scientific = scientificText(magnitude);
  if (decimal === null || Number(decimal) === 0) return scientific;
  if (magnitude < EXACT_DECIMAL_BELOW) return Number(decimal) === atFifteenDigits(magnitude) ? decimal : scientific;
  return Math.abs(Number(decimal) - magnitude) <= Math.abs(Number(scientific) - magnitude) ? decimal : scientific;
}

/** `number` as the General display writes it; a subnormal one, which has no digits, as 0 without a
 *  sign. A value that is not finite is written as JavaScript writes it; the callers never hand one. */
export function generalDisplayText(number: number): string {
  if (!Number.isFinite(number)) return String(number);
  if (number === 0 || writesNoDigits(Math.abs(number))) return "0";
  return `${number < 0 ? "-" : ""}${nearerForm(Math.abs(number))}`;
}
