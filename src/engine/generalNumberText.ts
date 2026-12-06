/**
 * A number as text, as Excel's General format writes it when a formula turns a number into text
 * (`&`, the text functions, `TEXT(x,"General")`). Pure.
 */

import { SMALLEST_NORMAL } from "./decimalText";

// Excel holds 15 significant digits; the digits JavaScript writes past them are not Excel's.
const SIGNIFICANT_DIGITS = 15;
// From 1E+15 a number has more digits than Excel holds, so it is written in scientific form.
const LARGEST_DECIMAL_EXPONENT = 14;
// Below 1E-06 General writes scientific form (`1E-07`), as JavaScript also does.
const SMALLEST_DECIMAL_EXPONENT = -6;
const EXPONENT_DIGITS = 2;
const TRAILING_ZEROS = /\.?0+$/;

/** The mantissa digits and decimal exponent of a finite, non-zero `number`, to 15 digits. */
function scientificParts(number: number): { mantissa: string; exponent: number } {
  const [mantissa = "0", exponent = "0"] = number.toExponential(SIGNIFICANT_DIGITS - 1).split("e");
  return { mantissa: mantissa.replace(TRAILING_ZEROS, ""), exponent: Number(exponent) };
}

/** `mantissa` and `exponent` as Excel writes scientific form: `1E+21`, `-1.5E-07`. */
function scientificText(mantissa: string, exponent: number): string {
  const sign = exponent < 0 ? "-" : "+";
  return `${mantissa}E${sign}${String(Math.abs(exponent)).padStart(EXPONENT_DIGITS, "0")}`;
}

/** `number` written as General writes it: at most 15 significant digits, in decimal form from
 *  1E-06 up to below 1E+15 and in scientific form outside that; one too small to be normal as 0. A value that is not finite is
 *  written as JavaScript writes it; the callers never hand one. */
export function generalNumberText(number: number): string {
  if (!Number.isFinite(number)) return String(number);
  if (number === 0) return "0";
  // Excel holds no value below the smallest normal number: it writes 0, with the sign it had.
  if (Math.abs(number) < SMALLEST_NORMAL) return number < 0 ? "-0" : "0";
  const { mantissa, exponent } = scientificParts(number);
  if (exponent > LARGEST_DECIMAL_EXPONENT || exponent < SMALLEST_DECIMAL_EXPONENT) return scientificText(mantissa, exponent);
  return String(Number(`${mantissa}e${exponent}`));
}
