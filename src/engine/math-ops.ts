/**
 * Rounding, modulo and significance math for the mathematical functions.
 *
 * Pure number-in / (number | formula-error-value)-out helpers. The rounding
 * direction and the domain rules are exactly where the engine diverged from
 * Excel (rounding toward +∞ instead of away from zero, modulo taking the
 * dividend's sign, negative bases and domains slipping through as NaN/∞), so
 * they are worth testing apart from the argument-reading handlers.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";
import { oddRootPower } from "./oddRoot";
import { loopPower, takesMultiplyLoop } from "./subnormalPower";
import { fifteenDigitsOf } from "./fifteenDigits";

const DECIMAL_BASE = 10;

const scale = (digits: number): number => Math.pow(DECIMAL_BASE, digits);

// Excel works to 15 significant digits: a computed quotient like 0.3 / 0.1 is
// 2.9999999999999996 in binary, which truncates the wrong way unless it is first
// read back at that precision, as 3.
const EXCEL_SIGNIFICANT_DIGITS = 15;
export const atExcelPrecision = (value: number): number => Number(value.toPrecision(EXCEL_SIGNIFICANT_DIGITS));

/** `magnitude` (finite, not negative) at the 15 digits Excel keeps, moved `digits` places in decimal:
 *  1.005 at 2 is 100.5 exactly, where the binary product is 100.49999999999999. */
function decimalShift(magnitude: number, digits: number): number {
  if (magnitude === 0) return 0;
  const kept = fifteenDigitsOf(magnitude);
  return Number(`${kept.digits[0]}.${kept.digits.slice(1)}e${kept.exponent + digits}`);
}

/** A whole number of units moved back `digits` places in decimal: 10000000000 at -5 is 1E+15 exactly,
 *  where dividing by the binary 1E-05 is not. */
function unitsBack(units: number, digits: number): number {
  if (units === 0) return 0;
  const [mantissa = "0", exponent = "0"] = units.toExponential().split("e");
  return Number(`${mantissa}e${Number(exponent) - digits}`);
}

/** Round |value| at `digits` decimals with `step` (round, ceil or floor), keeping the sign.
 *  A value that is already a whole number of those units, or too large to scale, has
 *  nothing to round: it is returned as it is, so an exact integer above 15 digits keeps
 *  its digits and 1e300 at 20 decimals does not overflow to Infinity. */
const roundMagnitude = (value: number, digits: number, step: (scaled: number) => number): number => {
  // So many negative digits that 10^digits underflows: every finite value is nearer 0 than one unit.
  if (scale(digits) === 0) return 0;
  const scaled = Math.abs(value) * scale(digits);
  if (!Number.isFinite(scaled) || (Number.isInteger(scaled) && scaled !== 0)) return value;
  return Math.sign(value) * unitsBack(step(decimalShift(Math.abs(value), digits)), digits);
};

/** The multiple of `significance` that `step` picks for `value`. When `value` is already a
 *  multiple, or the quotient overflows, it is returned unchanged for the same reason. */
export const toMultiple = (value: number, significance: number, step: (quotient: number) => number): number => {
  const quotient = value / significance;
  if (!Number.isFinite(quotient) || Number.isInteger(quotient)) return value;
  return atExcelPrecision(step(atExcelPrecision(quotient)) * significance);
};

/** Excel ROUND: half away from zero (JS `Math.round` breaks half toward +∞, so
 *  `ROUND(-2.5, 0)` came back -2 instead of -3). */
export function roundTo(value: number, digits: number): number {
  return roundMagnitude(value, digits, Math.round);
}

/** Excel ROUNDUP: away from zero. */
export function roundUpTo(value: number, digits: number): number | SpreadsheetError {
  // Away from zero, one such unit is 10^-digits, past the largest number there is.
  if (scale(digits) === 0 && value !== 0) return NUM_ERROR;
  return roundMagnitude(value, digits, Math.ceil);
}

/** Excel ROUNDDOWN: toward zero. */
export function roundDownTo(value: number, digits: number): number {
  return roundMagnitude(value, digits, Math.floor);
}

/** Excel's #NUM! case for FLOOR / CEILING: only a positive number with a negative
 *  significance; a negative number with a positive one rounds (CEILING(-2.5,2) is -2). */
const isPositiveOverNegative = (value: number, significance: number): boolean => value > 0 && significance < 0;

/** Excel FLOOR: the quotient by `significance` rounded down (FLOOR(-2.5,2) is -4,
 *  FLOOR(-2.5,-2) is -2). A zero significance is #DIV/0! — the division is what
 *  FLOOR reports, so it wins over the sign check. */
export function floorToSignificance(value: number, significance: number): number | SpreadsheetError {
  if (significance === 0) return DIV_ZERO_ERROR;
  if (isPositiveOverNegative(value, significance)) return NUM_ERROR;
  return toMultiple(value, significance, Math.floor);
}

/** Excel CEILING: the quotient by `significance` rounded up. A zero significance
 *  is 0 — deliberately NOT FLOOR's #DIV/0!, an asymmetry Excel keeps. */
export function ceilingToSignificance(value: number, significance: number): number | SpreadsheetError {
  if (significance === 0) return 0;
  if (isPositiveOverNegative(value, significance)) return NUM_ERROR;
  return toMultiple(value, significance, Math.ceil);
}

/** Excel MOD: result takes the divisor's sign (`MOD(-3, 2) === 1`); dividing by
 *  zero is #DIV/0!, not a silent 0. */
export function modulo(value: number, divisor: number): number | SpreadsheetError {
  if (divisor === 0) return DIV_ZERO_ERROR;
  return value - divisor * Math.floor(value / divisor);
}

/** Excel POWER: a negative base with a non-integer exponent is its real odd root
 *  when the exponent is 1/odd (`oddRoot.ts`), and otherwise has none, so #NUM!
 *  rather than JS's NaN. 0 to a negative power divides by zero (#DIV/0!), 0^0 is
 *  #NUM!, and a result too large for a number is #NUM! where JS answers Infinity. An integer
 *  exponent flushes a subnormal result as Excel's multiply loop does (`subnormalPower.ts`). */
export function power(base: number, exponent: number): number | SpreadsheetError {
  if (base < 0 && !Number.isInteger(exponent)) return oddRootPower(base, exponent) ?? NUM_ERROR;
  if (base === 0 && exponent < 0) return DIV_ZERO_ERROR;
  if (base === 0 && exponent === 0) return NUM_ERROR;
  const result = takesMultiplyLoop(exponent) ? loopPower(base, exponent) : Math.pow(base, exponent);
  if (isSpreadsheetErrorValue(result)) return result;
  return Number.isFinite(result) ? result : NUM_ERROR;
}

/** Natural log guarded to its domain: `LN(x)` for `x <= 0` is #NUM!, not
 *  -∞ / NaN. Reused by LN and LOG. */
export function safeLog(value: number): number | SpreadsheetError {
  if (value <= 0) return NUM_ERROR;
  return Math.log(value);
}

/** Excel LOG(value, base): a base that is not positive is #NUM!, and base 1 is #DIV/0!, since the
 *  answer divides by ln(1), which is 0. */
export function logWithBase(value: number, base: number): number | SpreadsheetError {
  const lnValue = safeLog(value);
  if (isSpreadsheetErrorValue(lnValue)) return lnValue;
  if (base <= 0) return NUM_ERROR;
  if (base === 1) return DIV_ZERO_ERROR;
  return lnValue / Math.log(base);
}

/** Base-10 log guarded to its domain (`LOG10(x)` for `x <= 0` is #NUM!). */
export function safeLog10(value: number): number | SpreadsheetError {
  if (value <= 0) return NUM_ERROR;
  return Math.log10(value);
}

/** Square root guarded to its domain (`SQRT(x)` for `x < 0` is #NUM!, not NaN). */
export function safeSqrt(value: number): number | SpreadsheetError {
  if (value < 0) return NUM_ERROR;
  return Math.sqrt(value);
}
