/**
 * Exact sums Σ cᵢ/dᵢ of several numerator columns c over one list of positive integer denominators d, as
 * fractions sharing one denominator. The powers of two are taken out of each dᵢ first and the fractions added
 * in pairs, so a denominator that is a double in units of 2^−1074 costs its significand's bits, not its
 * exponent's. Pure.
 */

import { nearestOf, ratio, type Rational } from "./exactRational";

// A quotient is first taken from its dividend carried to this many binary digits, exactly only where that
// cannot decide it.
const QUOTIENT_BITS = 128n;

/** Σ cᵢ/dᵢ = 2^exponent · numerators[j] / denominator for each column j; the denominator is odd. */
export interface InverseSums {
  exponent: bigint;
  denominator: bigint;
  numerators: bigint[];
}

/** numerator·2^exponent / denominator. */
export const scaledBy = (numerator: bigint, denominator: bigint, exponent: bigint): Rational =>
  exponent >= 0n ? ratio(numerator << exponent, denominator) : ratio(numerator, denominator << -exponent);

const trailingZeros = (value: bigint): bigint => BigInt((value & -value).toString(2).length - 1);

function leafOf(denominator: bigint, numerators: bigint[]): InverseSums {
  const twos = trailingZeros(denominator);
  return { exponent: -twos, denominator: denominator >> twos, numerators };
}

function joined(left: InverseSums, right: InverseSums): InverseSums {
  const exponent = left.exponent < right.exponent ? left.exponent : right.exponent;
  const [leftShift, rightShift] = [left.exponent - exponent, right.exponent - exponent];
  const numerators = left.numerators.map(
    (numerator, column) => ((numerator * right.denominator) << leftShift) + (((right.numerators[column] ?? 0n) * left.denominator) << rightShift),
  );
  return { exponent, denominator: left.denominator * right.denominator, numerators };
}

/** The sums over denominators[low, high), halved so the operands of each product stay alike in size. */
function sumsBetween(leaves: readonly InverseSums[], low: number, high: number): InverseSums {
  if (high - low === 1) return leaves[low] ?? { exponent: 0n, denominator: 1n, numerators: [] };
  const middle = Math.floor((low + high) / 2);
  return joined(sumsBetween(leaves, low, middle), sumsBetween(leaves, middle, high));
}

const bitLength = (value: bigint): bigint => BigInt(value.toString(2).length);

/** dividend/dᵢ for each positive denominator, rounded to a double once: the dividend (above 0) is bracketed
 *  between two whole numbers of 2^−shift, and the exact quotient taken only where the bracket's two ends round
 *  apart, so a long dividend is divided in full rarely. */
export function nearestQuotients(dividend: Rational, denominators: readonly bigint[]): number[] {
  const shift = QUOTIENT_BITS - (bitLength(dividend.numerator) - bitLength(dividend.denominator));
  const scaled = scaledBy(dividend.numerator, dividend.denominator, shift);
  const floor = scaled.numerator / scaled.denominator;
  return denominators.map((own) => {
    const low = nearestOf(ratio(floor, own), Number(shift));
    return low === nearestOf(ratio(floor + 1n, own), Number(shift)) ? low : nearestOf(ratio(dividend.numerator, dividend.denominator * own), 0);
  });
}

/** The columns of the terms sharing each denominator, added: a denominator met many times (equal variances)
 *  then enters the products once. */
function mergedByDenominator(denominators: readonly bigint[], columns: (index: number) => bigint[]): Map<bigint, bigint[]> {
  const merged = new Map<bigint, bigint[]>();
  denominators.forEach((denominator, index) => {
    const own = columns(index);
    const earlier = merged.get(denominator);
    merged.set(denominator, earlier === undefined ? own : earlier.map((value, column) => value + (own[column] ?? 0n)));
  });
  return merged;
}

/** Σ columns(i)[j] / denominators[i] for each column j, exactly; at least one positive denominator. */
export function inverseSums(denominators: readonly bigint[], columns: (index: number) => bigint[]): InverseSums {
  const leaves = [...mergedByDenominator(denominators, columns)].map(([denominator, numerators]) => leafOf(denominator, numerators));
  return sumsBetween(leaves, 0, leaves.length);
}
