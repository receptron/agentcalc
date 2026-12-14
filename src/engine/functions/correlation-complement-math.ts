/**
 * 1 − r² of paired data, worked exactly on the doubles read and rounded once. Formed from a rounded r, it is 0 once
 * r is within an ulp of ±1, and the tail of r's distribution with it, though the data's own 1 − r² is not. With
 * c(a, b) = n·Σab − Σa·Σb, 1 − r² = (c(x, x)·c(y, y) − c(x, y)²) / (c(x, x)·c(y, y)): every double is an integer
 * times a power of two, so each sum is an exact BigInt and only the final ratio rounds.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { bitLength, dyadicOf, roundedToDouble } from "./dyadic-sum-math";
import type { NumericPairs } from "./numericPairs";

const MIN_PAIRS = 2;
// Quotient bits beyond a double's 53, so the remainder only decides the last of them.
const QUOTIENT_BITS = 64;

/** `values` as integers over one shared power of two. */
function integersOf(values: readonly number[]): bigint[] {
  const dyadics = values.map(dyadicOf);
  const power = dyadics.reduce((least, dyadic) => Math.min(least, dyadic.power), 0);
  return dyadics.map((dyadic) => dyadic.integer << BigInt(dyadic.power - power));
}

const sumOf = (values: readonly bigint[]): bigint => values.reduce((sum, value) => sum + value, 0n);
const sumOfProducts = (left: readonly bigint[], right: readonly bigint[]): bigint => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0n), 0n);

/** n·Σab − Σa·Σb: n² times the sum of products of deviations from the means. */
const centredProduct = (left: readonly bigint[], right: readonly bigint[]): bigint =>
  BigInt(left.length) * sumOfProducts(left, right) - sumOf(left) * sumOf(right);

/** numerator / denominator, both positive or the numerator 0, rounded once to a double (ties to even). */
export function roundedRatio(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const shift = Math.max(0, bitLength(denominator) - bitLength(numerator) + QUOTIENT_BITS);
  const scaled = numerator << BigInt(shift);
  const quotient = scaled / denominator;
  const inexact = quotient * denominator !== scaled;
  // A sticky low bit keeps a remainder from reading as an exact tie.
  return roundedToDouble({ integer: inexact ? quotient * 2n + 1n : quotient, power: inexact ? -shift - 1 : -shift });
}

/** 1 − r² for `pairs`, rounded once; #DIV/0! for fewer than two pairs, a side that never varies, or a value that is not finite. */
export function correlationComplement(pairs: NumericPairs): number | SpreadsheetError {
  const finite = [...pairs.xs, ...pairs.ys].every(Number.isFinite);
  if (pairs.ys.length < MIN_PAIRS || !finite) return DIV_ZERO_ERROR;
  const [x, y] = [integersOf(pairs.xs), integersOf(pairs.ys)];
  const spreads = centredProduct(x, x) * centredProduct(y, y);
  if (spreads === 0n) return DIV_ZERO_ERROR;
  const cross = centredProduct(x, y);
  return roundedRatio(spreads - cross * cross, spreads);
}

// Past this |r| the exact 1 − r² keeps digits r has lost; nearer 0 r's own logs keep r² better than 1 − r² does.
const SHARPER_ABOVE = 0.5;

/** The exact 1 − r² for pairs whose correlation `r` is far enough from 0 for it to be the sharper. */
export function sharperComplement(pairs: NumericPairs, r: number): number | undefined {
  if (!(Math.abs(r) > SHARPER_ABOVE)) return undefined;
  const complement = correlationComplement(pairs);
  return typeof complement === "number" ? complement : undefined;
}
