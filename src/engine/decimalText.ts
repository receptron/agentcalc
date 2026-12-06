/**
 * A number written in decimal (`-1.5`, `.5`, `2e3`) read as Excel reads text: 15 significant digits
 * kept and the rest dropped, the decimal exponent of the first of them between -309 and 307 (a
 * percent folds two places into it first), and a value below the smallest normal double read as 0.
 * Pure: text in, a number or null out.
 */

const SIGNIFICANT_DIGITS = 15;
const LARGEST_EXPONENT = 307;
const SMALLEST_EXPONENT = -309;
/** The smallest positive normal double; Excel holds nothing between it and 0. */
export const SMALLEST_NORMAL = 2.2250738585072014e-308;
const PERCENT_PLACES = 2;
/** Excel reads no text longer than this as a number, a date or a time. */
export const MAX_VALUE_TEXT_LENGTH = 255;

const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i;

/** Whether `text` is short enough for Excel to read as a value at all. */
export const fitsValueTextLength = (text: string): boolean => text.length <= MAX_VALUE_TEXT_LENGTH;

/** The number `plain` writes, divided by 100 for each of `percents`; null when it is no decimal
 *  number or lies outside the range Excel reads. */
export function decimalTextValue(plain: string, percents = 0): number | null {
  const [, sign = "", whole = "", fraction = "", exponent = "0"] = DECIMAL.exec(plain) ?? [];
  if (whole === "" && fraction === "") return null;
  const digits = whole + fraction;
  const firstSignificant = digits.search(/[1-9]/);
  const leadingAt = firstSignificant === -1 ? digits.length : firstSignificant;
  const leadingExponent = Number(exponent) - PERCENT_PLACES * percents + whole.length - leadingAt - 1;
  if (leadingExponent < SMALLEST_EXPONENT || leadingExponent > LARGEST_EXPONENT) return null;
  if (firstSignificant === -1) return Number(`${sign}0`);
  const kept = digits.slice(leadingAt, leadingAt + SIGNIFICANT_DIGITS);
  const value = Number(`${sign}0.${kept}e${leadingExponent + 1}`);
  return Math.abs(value) < SMALLEST_NORMAL ? 0 : value;
}
