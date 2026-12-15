/**
 * 1 − r² of paired data, worked exactly on the doubles read and rounded once. Formed from a rounded r, it is 0 once
 * r is within an ulp of ±1, and the tail of r's distribution with it, though the data's own 1 − r² is not. With
 * c(a, b) = n·Σab − Σa·Σb, 1 − r² = (c(x, x)·c(y, y) − c(x, y)²) / (c(x, x)·c(y, y)): every double is an integer
 * times a power of two, so each sum is an exact BigInt and only the final ratio rounds. Its logarithm is kept
 * beside it, taken from the exact ratio where the rounded one is subnormal or 0.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { bitLength, dyadicOf, roundedToDouble } from "./dyadic-sum-math";
import type { NumericPairs } from "./numericPairs";

const MIN_PAIRS = 2;
// Quotient bits beyond a double's 53, so the remainder only decides the last of them.
const QUOTIENT_BITS = 64;
const SMALLEST_NORMAL = 2 ** -1022;

/** 1 − r² rounded once, its natural logarithm, and |r| = √(r²) rounded once. */
export interface CorrelationComplement {
  value: number;
  logarithm: number;
  magnitude: number;
}

/** `values` as integers over one shared power of two. */
function integersOf(values: readonly number[]): bigint[] {
  const dyadics = values.map(dyadicOf);
  const power = dyadics.reduce((least, dyadic) => Math.min(least, dyadic.power), 0);
  return dyadics.map((dyadic) => dyadic.integer << BigInt(dyadic.power - power));
}

const sumOf = (values: readonly bigint[]): bigint => values.reduce((sum, value) => sum + value, 0n);
const sumOfProducts = (left: readonly bigint[], right: readonly bigint[]): bigint => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0n), 0n);

/** n·Σab − Σa·Σb: n times the sum of products of deviations from the means. */
const centredProduct = (left: readonly bigint[], right: readonly bigint[]): bigint =>
  BigInt(left.length) * sumOfProducts(left, right) - sumOf(left) * sumOf(right);

const quotientShift = (numerator: bigint, denominator: bigint): number => Math.max(0, bitLength(denominator) - bitLength(numerator) + QUOTIENT_BITS);

/** numerator / denominator, both positive or the numerator 0, rounded once to a double (ties to even). */
export function roundedRatio(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const shift = quotientShift(numerator, denominator);
  const scaled = numerator << BigInt(shift);
  const quotient = scaled / denominator;
  return roundedWithSticky(quotient, quotient * denominator !== scaled, -shift);
}

/** integer · 2^power rounded once, where `inexact` says the true value lies strictly above it. */
function roundedWithSticky(integer: bigint, inexact: boolean, power: number): number {
  // A sticky low bit keeps a remainder from reading as an exact tie.
  return roundedToDouble(inexact ? { integer: integer * 2n + 1n, power: power - 1 } : { integer, power });
}

/** ⌊√value⌋ by Newton's steps from above, which fall to it and then stop falling. */
function integerSquareRoot(value: bigint): bigint {
  if (value < 2n) return value;
  const step = (guess: bigint): bigint => {
    const next = (guess + value / guess) >> 1n;
    return next >= guess ? guess : step(next);
  };
  return step(1n << BigInt(Math.ceil(bitLength(value) / 2)));
}

/** √(numerator / denominator), both positive or the numerator 0, rounded once to a double. */
export function roundedRootRatio(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const shift = Math.ceil(quotientShift(numerator, denominator) / 2) + QUOTIENT_BITS;
  const scaled = numerator << BigInt(2 * shift);
  const quotient = scaled / denominator;
  const root = integerSquareRoot(quotient);
  return roundedWithSticky(root, root * root !== quotient || quotient * denominator !== scaled, -shift);
}

/** ln(numerator / denominator) from a quotient of at least 64 bits, so a ratio below the doubles keeps its digits; for
 *  a ratio near 1 the shift's ln 2 cancels, and ln of the rounded ratio is the closer. */
export function ratioLogarithm(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return -Infinity;
  const shift = quotientShift(numerator, denominator);
  return Math.log(Number((numerator << BigInt(shift)) / denominator)) - shift * Math.LN2;
}

/** The ratio and its logarithm: ln of the rounded ratio while that is a normal number, which is as close. */
function withLogarithm(numerator: bigint, denominator: bigint): { value: number; logarithm: number } {
  const value = roundedRatio(numerator, denominator);
  return { value, logarithm: value >= SMALLEST_NORMAL ? Math.log(value) : ratioLogarithm(numerator, denominator) };
}

/** 1 − r² for `pairs`, rounded once; #DIV/0! for fewer than two pairs, a side that never varies, or a value that is not finite. */
export function correlationComplement(pairs: NumericPairs): CorrelationComplement | SpreadsheetError {
  const finite = [...pairs.xs, ...pairs.ys].every(Number.isFinite);
  if (pairs.ys.length < MIN_PAIRS || !finite) return DIV_ZERO_ERROR;
  const [x, y] = [integersOf(pairs.xs), integersOf(pairs.ys)];
  const spreads = centredProduct(x, x) * centredProduct(y, y);
  if (spreads === 0n) return DIV_ZERO_ERROR;
  const cross = centredProduct(x, y);
  return { ...withLogarithm(spreads - cross * cross, spreads), magnitude: roundedRootRatio(cross * cross, spreads) };
}

// Past this |r| the exact 1 − r² keeps digits r has lost; nearer 0 r's own logs keep r² better than 1 − r² does.
const SHARPER_ABOVE = 0.5;

/** The exact 1 − r² for pairs whose correlation `r` is far enough from 0 for it to be the sharper. */
export function sharperComplement(pairs: NumericPairs, r: number): CorrelationComplement | undefined {
  if (!(Math.abs(r) > SHARPER_ABOVE)) return undefined;
  const complement = correlationComplement(pairs);
  return isSpreadsheetErrorValue(complement) ? undefined : complement;
}
