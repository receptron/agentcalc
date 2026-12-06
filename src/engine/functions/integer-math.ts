/**
 * The rules behind FACT, FACTDOUBLE, COMBIN, COMBINA, MULTINOMIAL, PERMUT, GCD, LCM, QUOTIENT, MROUND, EVEN and ODD, as
 * Excel applies them: arguments are truncated to integers where Excel truncates them, and a value
 * outside the function's domain is #NUM! (a zero divisor #DIV/0!) rather than a plausible number.
 */

import { atExcelPrecision } from "../math-ops";
import { snappedWhole } from "../digitCount";
import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** The integer part at Excel's 15 significant digits, as TRUNC takes it: 1.999999999999999 is 2. */
const wholePart = (value: number): number => Math.trunc(atExcelPrecision(value));

// The largest n whose n! is a finite double, as in Excel.
const MAX_FACTORIAL_ARG = 170;

// More factors than this, all but one at least 2, pass 2^1024 and overflow a double: the answer is
// #NUM! without building them (FACTDOUBLE(9007199254740991) would allocate them all).
const MAX_FINITE_FACTORS = 1100;

/** from·(from+step)·…·to, or Infinity when there are too many factors to be finite. */
function productOf(from: number, to: number, step: number): number {
  const count = Math.max(0, Math.floor((to - from) / step) + 1);
  if (count > MAX_FINITE_FACTORS) return Number.POSITIVE_INFINITY;
  return Array.from({ length: count }, (_, i) => from + i * step).reduce((product, n) => product * n, 1);
}

/** FACT: n! of n read as `snappedWhole` reads it; a negative n, or one too large for a double, is #NUM!. */
export function factorial(value: number): number | SpreadsheetError {
  const n = snappedWhole(value);
  return n < 0 || n > MAX_FACTORIAL_ARG ? NUM_ERROR : productOf(1, n, 1);
}

/** FACTDOUBLE: n!! (n·(n−2)·…); -1 and 0 are 1, anything below -1 #NUM!. */
export function doubleFactorial(value: number): number | SpreadsheetError {
  const n = wholePart(value);
  if (n < -1) return NUM_ERROR;
  const product = productOf(n % 2 === 0 ? 2 : 1, n, 2);
  return Number.isFinite(product) ? product : NUM_ERROR;
}

// Excel reads a count as a 32-bit integer: one at the largest (2^31−1) or past it is #NUM!.
const FIRST_UNCOUNTED = 2 ** 31 - 1;

/** Whether a truncated count of objects is one Excel counts: from 0 up to below 2^31−1. */
export const isCountable = (whole: number): boolean => whole >= 0 && whole < FIRST_UNCOUNTED;

/** The truncated (n, k) of COMBIN / PERMUT, or #NUM! for an uncountable n, a negative k or k past n. */
const chooseArgs = (n: number, k: number): [number, number] | SpreadsheetError => {
  const [whole, chosen] = [wholePart(n), wholePart(k)];
  return !isCountable(whole) || chosen < 0 || chosen > whole ? NUM_ERROR : [whole, chosen];
};

/** PERMUT: n!/(n−k)!, the ordered ways to choose k of n; Excel wants n ≥ 1 here, unlike COMBIN. */
export function permutations(n: number, k: number): number | SpreadsheetError {
  if (wholePart(n) <= 0) return NUM_ERROR;
  const args = chooseArgs(n, k);
  if (!Array.isArray(args)) return args;
  const [whole, chosen] = args;
  // Past 2^53, whole - 0 + 1 rounds back to whole and the empty product would read one factor.
  if (chosen === 0) return 1;
  const product = productOf(whole - chosen + 1, whole, 1);
  return Number.isFinite(product) ? product : NUM_ERROR;
}

/** n!/(k!(n−k)!) exactly, one factor at a time, or null when it is certainly past the largest double. */
function exactCombinations(whole: number, chosen: number): bigint | null {
  // Choosing none is 1 however large n is (the 15-digit reading takes the largest double past it).
  if (chosen === 0 || (chosen === whole && Number.isFinite(whole))) return 1n;
  const smaller = Math.min(chosen, whole - chosen);
  // n ≥ 2·smaller, so the count is at least 2^smaller. A sum of arguments (COMBINA's n+k−1,
  // MULTINOMIAL's running total) can itself pass the largest double.
  if (smaller > MAX_FINITE_FACTORS || !Number.isFinite(whole)) return null;
  const below = BigInt(whole) - BigInt(smaller);
  return Array.from({ length: smaller }, (_, i) => BigInt(i + 1)).reduce((so, i) => (so * (below + i)) / i, 1n);
}

/** An exact count as the nearest double, or #NUM! past the largest one. */
const nearestDouble = (count: bigint | null): number | SpreadsheetError => {
  const answer = count === null ? Number.POSITIVE_INFINITY : Number(count);
  return Number.isFinite(answer) ? answer : NUM_ERROR;
};

/** COMBIN: n!/(k!(n−k)!), exact before it is rounded once to a double. */
export function combinations(n: number, k: number): number | SpreadsheetError {
  const args = chooseArgs(n, k);
  return Array.isArray(args) ? nearestDouble(exactCombinations(...args)) : args;
}

/** COMBINA: the ways to choose k of n with repetition, COMBIN(n+k−1, k), k past n included; n = 0
 *  with k > 0 is #NUM! there, as k passes n+k−1. */
export function combinationsWithRepetition(n: number, k: number): number | SpreadsheetError {
  const [whole, chosen] = [wholePart(n), wholePart(k)];
  if (!isCountable(whole) || !(chosen >= 0)) return NUM_ERROR;
  // COMBIN(n−1, 0) is 1 for every n, n = 0 included, where chooseArgs would refuse −1.
  return chosen === 0 ? 1 : combinations(whole + chosen - 1, chosen);
}

/** base^exponent of a whole base and exponent ≥ 0, exact before it is rounded once to a double. */
export function exactPower(base: number, exponent: number): number | SpreadsheetError {
  // 0^k and 1^k never grow; a base of 2 or more passes the largest double within that many factors.
  if (base <= 1) return base ** exponent;
  return exponent > MAX_FINITE_FACTORS ? NUM_ERROR : nearestDouble(BigInt(base) ** BigInt(exponent));
}

/** MULTINOMIAL: (Σn)!/Πn!, the exact product of COMBIN(running total + n, n), rounded once. */
export function multinomial(values: number[]): number | SpreadsheetError {
  const wholes = values.map(wholePart);
  if (wholes.some((n) => n < 0)) return NUM_ERROR;
  const start: { total: number; count: bigint | null } = { total: 0, count: 1n };
  const { count } = wholes.reduce(({ total, count: so }, n) => {
    // Adding none, or adding to none, is one way, however large the other side is.
    const ways = n === 0 || total === 0 ? 1n : exactCombinations(total + n, n);
    return { total: total + n, count: so === null || ways === null ? null : so * ways };
  }, start);
  return nearestDouble(count);
}

const gcdOfTwo = (a: number, b: number): number => (b === 0 ? a : gcdOfTwo(b, a % b));

// Excel's GCD and LCM refuse a value from 2^53 up, the first integer a double cannot follow by its successor.
const FIRST_UNSAFE_INTEGER = Number.MAX_SAFE_INTEGER + 1;

/** The truncated values of GCD / LCM, or #NUM! for a negative one or one at 2^53 or past it. The bound is
 *  read before the 15-digit rounding, which would take 2^53 down to 9007199254740990. */
const wholeNonNegatives = (values: number[]): number[] | SpreadsheetError => {
  if (values.some((value) => value >= FIRST_UNSAFE_INTEGER)) return NUM_ERROR;
  const wholes = values.map(wholePart);
  return wholes.some((n) => n < 0) ? NUM_ERROR : wholes;
};

/** GCD: the greatest common divisor; all zeros (or none) is 0. */
export function greatestCommonDivisor(values: number[]): number | SpreadsheetError {
  const wholes = wholeNonNegatives(values);
  return Array.isArray(wholes) ? wholes.reduce(gcdOfTwo, 0) : wholes;
}

/** LCM: the least common multiple; any zero makes it 0, as in Excel. */
export function leastCommonMultiple(values: number[]): number | SpreadsheetError {
  const wholes = wholeNonNegatives(values);
  if (!Array.isArray(wholes)) return wholes;
  if (wholes.includes(0)) return 0;
  const multiple = wholes.reduce((so, n) => (so / gcdOfTwo(so, n)) * n, 1);
  return multiple >= FIRST_UNSAFE_INTEGER ? NUM_ERROR : multiple;
}

/** QUOTIENT: the integer part of the division. */
export const quotient = (numerator: number, denominator: number): number | SpreadsheetError =>
  denominator === 0 ? DIV_ZERO_ERROR : Math.trunc(atExcelPrecision(numerator / denominator));

// Excel counts a quotient this close below a half as the half (MROUND(0.145,0.01) rounds up), but not one
// further below (MROUND(6.05,0.1) rounds down); its recorded answers bracket the value tightly.
const HALF_STEP_TOLERANCE = 5e-15;
const HALF = 0.5;

/** The whole number of steps nearest a non-negative quotient, a half (or just under, by the tolerance) rounding up. */
export function nearestWholeStep(quotient: number): number {
  const whole = Math.floor(quotient);
  return quotient - whole >= HALF - HALF_STEP_TOLERANCE ? whole + 1 : whole;
}

/** MROUND: the nearest multiple, a half away from zero; a zero multiple is 0, opposite signs #NUM!. */
export function roundToMultiple(value: number, multiple: number): number | SpreadsheetError {
  if (multiple === 0 || value === 0) return 0;
  if (Math.sign(value) !== Math.sign(multiple)) return NUM_ERROR;
  const steps = nearestWholeStep(Math.abs(value) / Math.abs(multiple));
  return Math.sign(value) * atExcelPrecision(steps * Math.abs(multiple));
}

/** EVEN: away from zero to the nearest even integer. */
export const roundToEven = (value: number): number => Math.sign(value) * Math.ceil(atExcelPrecision(Math.abs(value) / 2)) * 2;

/** ODD: away from zero to the nearest odd integer; 0 is 1. */
export function roundToOdd(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const up = Math.ceil(atExcelPrecision(Math.abs(value)));
  return sign * (up % 2 === 1 ? up : up + 1);
}
