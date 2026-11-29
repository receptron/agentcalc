/**
 * Numbers as text and text as numbers, as Microsoft's FIXED, DOLLAR and NUMBERVALUE pages define
 * them. Pure: values in, text, a number or the error Excel answers out.
 */

import { roundTo } from "./math-ops";
import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const MAX_DECIMALS = 127;
// Number#toFixed takes at most 100 digits, and writes 1e21 and above in exponent form.
const TO_FIXED_DIGITS = 100;
const TO_FIXED_LIMIT = 1e21;
const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;
const PERCENT_SCALE = 100;
const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** FIXED: `number` rounded to `decimals` (half away from zero; negative rounds left of the point),
 *  with thousands commas unless `noCommas`. More than 127 decimals is #VALUE!. */
export function fixedText(number: number, decimals: number, noCommas: boolean): string | SpreadsheetError {
  const places = Math.trunc(decimals);
  if (places > MAX_DECIMALS) return VALUE_ERROR;
  const rounded = roundTo(number, places);
  const [whole, fraction] = decimalParts(Math.abs(rounded), Math.max(places, 0));
  const grouped = noCommas ? whole : whole.replace(THOUSANDS, ",");
  const sign = rounded < 0 ? "-" : "";
  return fraction === undefined ? `${sign}${grouped}` : `${sign}${grouped}.${fraction}`;
}

/** The whole and fraction digits of a non-negative `value` written with `places` decimals; past
 *  what toFixed writes, the whole part comes from a BigInt and the extra decimals are zeros. */
function decimalParts(value: number, places: number): [string, string | undefined] {
  const written = value < TO_FIXED_LIMIT ? value.toFixed(Math.min(places, TO_FIXED_DIGITS)) : BigInt(Math.round(value)).toString();
  const [whole = "", fraction = ""] = written.split(".");
  return [whole, places === 0 ? undefined : fraction.padEnd(places, "0")];
}

/** DOLLAR: FIXED with commas and a dollar sign, a negative amount in parentheses. */
export function dollarText(number: number, decimals: number): string | SpreadsheetError {
  const amount = fixedText(Math.abs(number), decimals, false);
  if (typeof amount !== "string") return amount;
  const isNegative = roundTo(number, Math.trunc(decimals)) < 0;
  return isNegative ? `($${amount})` : `$${amount}`;
}

/** The first character of a separator argument, or `fallback` for an empty one. */
const separatorOf = (written: string, fallback: string): string => written.charAt(0) || fallback;

/** NUMBERVALUE: `text` with spaces gone, its group separators dropped and its decimal separator
 *  read as the point; each trailing % divides by 100. #VALUE! for one separator used as both, two
 *  decimal separators, a group separator after the decimal one, or anything else that is no number. */
export function numberValueOf(text: string, decimalSeparator: string, groupSeparator: string): number | SpreadsheetError {
  const decimal = separatorOf(decimalSeparator, ".");
  const group = separatorOf(groupSeparator, ",");
  if (decimal === group) return VALUE_ERROR;
  const compact = text.replace(/\s+/g, "");
  const body = compact.replace(/%+$/, "");
  const percents = compact.length - body.length;
  if (body === "") return percents === 0 ? 0 : VALUE_ERROR;
  const [wholePart = "", fractionPart, ...extra] = body.split(decimal);
  if (extra.length > 0 || (fractionPart ?? "").includes(group)) return VALUE_ERROR;
  const plain = fractionPart === undefined ? wholePart.split(group).join("") : `${wholePart.split(group).join("")}.${fractionPart}`;
  const value = PLAIN_NUMBER.test(plain) ? Number(plain) / PERCENT_SCALE ** percents : NaN;
  return Number.isFinite(value) ? value : VALUE_ERROR;
}
