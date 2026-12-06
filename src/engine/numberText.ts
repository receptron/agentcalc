/**
 * Numbers as text and text as numbers, as Microsoft's FIXED, DOLLAR and NUMBERVALUE pages define
 * them. Pure: values in, text, a number or the error Excel answers out.
 */

import { roundTo } from "./math-ops";
import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { snappedWhole } from "./digitCount";
import { decimalTextValue, fitsValueTextLength } from "./decimalText";

const MAX_DECIMALS = 127;
// Excel holds 15 significant digits; every digit written past them is 0.
const SIGNIFICANT_DIGITS = 15;
const PERCENT_SCALE = 100;
const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;

/** FIXED: `number` rounded to `decimals` (half away from zero; negative rounds left of the point),
 *  with thousands commas unless `noCommas`; `decimals` is read as `snappedWhole` reads it. More
 *  than 127 decimals is #VALUE!. */
export function fixedText(number: number, decimals: number, noCommas: boolean): string | SpreadsheetError {
  const places = snappedWhole(decimals);
  if (places > MAX_DECIMALS) return VALUE_ERROR;
  const rounded = roundTo(number, places);
  const [whole, fraction] = decimalParts(Math.abs(rounded), Math.max(places, 0));
  const grouped = noCommas ? whole : whole.replace(THOUSANDS, ",");
  const sign = rounded < 0 ? "-" : "";
  return fraction === undefined ? `${sign}${grouped}` : `${sign}${grouped}.${fraction}`;
}

/** The whole and fraction digits of a non-negative `value` written with `places` decimals: its 15
 *  significant digits and zeros after them, never the binary tail toFixed shows (1.234 to 20
 *  places is 1.23400000000000000000), and never exponent form. */
function decimalParts(value: number, places: number): [string, string | undefined] {
  const [mantissa = "0", exponentText = "0"] = value.toExponential(SIGNIFICANT_DIGITS - 1).split("e");
  const digits = mantissa.replace(".", "").replace(/0+$/, "") || "0";
  const exponent = value === 0 ? 0 : Number(exponentText);
  const whole = exponent >= 0 ? digits.slice(0, exponent + 1).padEnd(exponent + 1, "0") : "0";
  const fraction = exponent >= 0 ? digits.slice(exponent + 1) : "0".repeat(-exponent - 1) + digits;
  return [whole, places === 0 ? undefined : fraction.padEnd(places, "0").slice(0, places)];
}

/** DOLLAR: FIXED with commas and a dollar sign, a negative amount in parentheses. The currency
 *  format picks its negative section by the sign before rounding, so -0.001 is ($0.00); negative
 *  decimals round the number before it is formatted, so there the rounded sign counts (-4 to -1 is $0). */
export function dollarText(number: number, decimals: number): string | SpreadsheetError {
  const amount = fixedText(Math.abs(number), decimals, false);
  if (typeof amount !== "string") return amount;
  const places = snappedWhole(decimals);
  const formatted = places < 0 ? roundTo(number, places) : number;
  return formatted < 0 ? `($${amount})` : `$${amount}`;
}

// What may stand between the separators: digits, a sign and an exponent, never another separator.
const NUMBER_PIECE = /^[\d+\-eE]*$/;

/** `body` split at its decimal separator (none when it is ""), or null for two of them. */
function splitAtDecimal(body: string, decimal: string): [string, string | undefined] | null {
  if (decimal === "") return [body, undefined];
  const [whole = "", fraction, ...extra] = body.split(decimal);
  return extra.length > 0 ? null : [whole, fraction];
}

/** NUMBERVALUE: `text` with spaces gone, its group separators dropped and its decimal separator
 *  read as the point; each trailing % divides by 100. The separators are the first character of
 *  each argument, "" meaning none (only a left-out argument takes "." or ","). #VALUE! for one
 *  separator used as both, two decimal separators, a group one after the decimal, any other
 *  separator, text longer than Excel reads, a number outside its range, or anything else that is
 *  no number; digits and range as `decimalTextValue` reads them. */
export function numberValueOf(text: string, decimalSeparator: string, groupSeparator: string): number | SpreadsheetError {
  const [decimal, group] = [decimalSeparator.charAt(0), groupSeparator.charAt(0)];
  if ((decimal !== "" && decimal === group) || !fitsValueTextLength(text)) return VALUE_ERROR;
  const compact = text.replace(/\s+/g, "");
  const body = compact.replace(/%+$/, "");
  const percents = compact.length - body.length;
  if (body === "") return percents === 0 ? 0 : VALUE_ERROR;
  const parts = splitAtDecimal(body, decimal);
  if (parts === null) return VALUE_ERROR;
  const [wholePart, fractionPart] = parts;
  const whole = group === "" ? wholePart : wholePart.split(group).join("");
  if (!NUMBER_PIECE.test(whole) || !NUMBER_PIECE.test(fractionPart ?? "")) return VALUE_ERROR;
  const plain = fractionPart === undefined ? whole : `${whole}.${fractionPart}`;
  // A trailing percent divides the number once it is read: `1e309%` is out of range.
  const value = decimalTextValue(plain);
  return value === null ? VALUE_ERROR : value / PERCENT_SCALE ** percents;
}
