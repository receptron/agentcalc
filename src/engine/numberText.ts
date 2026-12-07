/**
 * Numbers as text and text as numbers, as Microsoft's FIXED, USDOLLAR and NUMBERVALUE pages define
 * them and ja-JP Excel writes DOLLAR. Pure: values in, text, a number or the error Excel answers out.
 */

import { roundTo } from "./math-ops";
import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { snappedWhole } from "./digitCount";
import { fitsValueTextLength } from "./decimalText";
import { fifteenDigitsOf } from "./fifteenDigits";

const MAX_DECIMALS = 127;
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
  const { digits: kept, exponent } = value === 0 ? { digits: "0", exponent: 0 } : fifteenDigitsOf(value);
  const digits = kept.replace(/0+$/, "") || "0";
  const whole = exponent >= 0 ? digits.slice(0, exponent + 1).padEnd(exponent + 1, "0") : "0";
  const fraction = exponent >= 0 ? digits.slice(exponent + 1) : "0".repeat(-exponent - 1) + digits;
  return [whole, places === 0 ? undefined : fraction.padEnd(places, "0").slice(0, places)];
}

/** Whether a currency amount is written in its negative form. The currency format picks its
 *  negative section by the sign before rounding, so -0.001 to 2 places is negative; negative
 *  decimals round the number before it is formatted, so there the rounded sign counts (-4 to -1 is not). */
function writtenNegative(number: number, decimals: number): boolean {
  const places = snappedWhole(decimals);
  return (places < 0 ? roundTo(number, places) : number) < 0;
}

/** USDOLLAR: FIXED with commas and a dollar sign, a negative amount in parentheses. */
export function dollarText(number: number, decimals: number): string | SpreadsheetError {
  const amount = fixedText(Math.abs(number), decimals, false);
  if (typeof amount !== "string") return amount;
  return writtenNegative(number, decimals) ? `($${amount})` : `$${amount}`;
}

/** DOLLAR as ja-JP Excel writes it: FIXED with commas after a yen sign (U+00A5), a negative amount
 *  with a minus after the sign (`¥-1,235`), the negative form chosen as USDOLLAR chooses it. */
export function yenText(number: number, decimals: number): string | SpreadsheetError {
  const amount = fixedText(Math.abs(number), decimals, false);
  if (typeof amount !== "string") return amount;
  return writtenNegative(number, decimals) ? `¥-${amount}` : `¥${amount}`;
}

/** Reads what is left of NUMBERVALUE's text as VALUE reads text; null when it holds no number. */
export type ValueTextReader = (text: string) => number | null;

// Digits of other scripts NUMBERVALUE reads: Arabic-Indic and Thai from zero, Ethiopic from one.
const DIGIT_RUNS: readonly { first: number; value: number; count: number }[] = [
  { first: 0x0660, value: 0, count: 10 },
  { first: 0x0e50, value: 0, count: 10 },
  { first: 0x1369, value: 1, count: 9 },
];
const ASCII_SPACES = /[ \t\n\r\f\v]+/g;
const TRAILING_PERCENTS = /%+$/;

/** One character as an ASCII digit when it is a digit of the scripts above, else itself. */
function asciiDigit(character: string): string {
  const codePoint = character.codePointAt(0) ?? 0;
  const run = DIGIT_RUNS.find(({ first, count }) => codePoint >= first && codePoint < first + count);
  return run === undefined ? character : String(run.value + codePoint - run.first);
}

/** `text` with other scripts' digits as ASCII digits. */
const asciiDigits = (text: string): string => Array.from(text, asciiDigit).join("");

/** `body` split at its decimal separator, or null for two of them. */
function splitAtDecimal(body: string, decimal: string): [string, string | undefined] | null {
  const [whole = "", fraction, ...extra] = body.split(decimal);
  return extra.length > 0 ? null : [whole, fraction];
}

/** The text with its group separators dropped and its decimal separator as `.`, or null for two
 *  decimal separators or a group one after it. */
function withPoint(text: string, decimal: string, group: string): string | null {
  const parts = splitAtDecimal(text, decimal);
  if (parts === null) return null;
  const [wholePart, fractionPart] = parts;
  if (fractionPart !== undefined && group !== "" && fractionPart.includes(group)) return null;
  const whole = group === "" ? wholePart : wholePart.split(group).join("");
  return fractionPart === undefined ? whole : `${whole}.${fractionPart}`;
}

/** The number `plain` holds once its trailing ASCII percents are off (each divides by 100): 0 when
 *  nothing is left, otherwise as `readText` reads it, other scripts' digits as digits. */
function percentFolded(plain: string, readText: ValueTextReader): number | null {
  const body = plain.replace(TRAILING_PERCENTS, "");
  const value = body === "" ? 0 : readText(asciiDigits(body));
  return value === null ? null : value / PERCENT_SCALE ** (plain.length - body.length);
}

/** NUMBERVALUE: `text` with ASCII spaces gone, its group separators dropped and its decimal
 *  separator read as the point, matched as written (a full-width comma is no `,`); trailing ASCII
 *  percents each divide by 100 and the rest, Arabic-Indic, Thai and Ethiopic digits read as digits,
 *  is read as VALUE reads text (`readText`, which judges full-width forms and other spaces), nothing
 *  left being 0. The separators are the first character of each argument. #VALUE! for one separator
 *  used as both, an empty decimal separator, two decimal separators, a group one after the decimal,
 *  text longer than Excel reads, or anything VALUE reads as no number. */
export function numberValueOf(text: string, decimalSeparator: string, groupSeparator: string, readText: ValueTextReader): number | SpreadsheetError {
  const [decimal, group] = [decimalSeparator.charAt(0), groupSeparator.charAt(0)];
  if (decimal === "" || decimal === group || !fitsValueTextLength(text)) return VALUE_ERROR;
  const plain = withPoint(text.replace(ASCII_SPACES, ""), decimal, group);
  const value = plain === null ? null : percentFolded(plain, readText);
  return value === null ? VALUE_ERROR : value;
}
