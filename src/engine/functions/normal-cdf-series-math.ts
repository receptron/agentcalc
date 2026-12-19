/**
 * Φ(z) for |z| ≤ SERIES_REACH from its Maclaurin series ½ + z/√(2π)·Σ cₙwⁿ, cₙ = 1/(n!(2n + 1)), w = −z²/2, summed in
 * double-double by Horner's rule and cut where the tail cannot move the rounded result. From n ≥ |w| on the terms
 * alternate and shrink, so the tail past term N is below cN·|w|^N; the series stops at the first such N where
 * |z|/√(2π)·cN·|w|^N ≤ 2^-107·F, F a lower bound of Φ(z). The dropped tail is then below 2^-54 of a unit of Φ's double,
 * since that unit is at least 2^-53·Φ. The sum's own error is the bound on the answer: ½ + z/√(2π)·Σ cancels, and it
 * reaches 2^-52·K(z) of a unit of Φ, K(z) = (½ + |z|/√(2π)·Σ cₙ|w|ⁿ)/Φ(z): 1 at z = 0, about 2^11.2 at 4.5 and about
 * 2^29.4 at −4.5, an observed envelope (the error measured up to 2^-0.6 of it), not a proof. So the answer is the nearest double except
 * where Φ(z) is within that of halfway between two, and there one of the two. Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddOf, ddProduct, ddValue, type DoubleDouble } from "./double-double-math";
import { INV_ROOT_TWO_PI, SERIES_TERMS } from "./normal-cdf-excess-math";

const MEDIAN_MASS = 0.5;
const TAIL_SHARE = 2 ** -107;
const ROOT_TWO_PI = Math.sqrt(2 * Math.PI);
// Veltkamp's splitter for doubles: 2^27 + 1, as in double-double-math.
const SPLITTER = 134217729;

/** 1/n! for n below SERIES_TERMS, each from the last, as double-doubles. */
const INVERSE_FACTORIALS = Array.from({ length: SERIES_TERMS - 1 }).reduce<DoubleDouble[]>(
  (list, _, index) => [...list, ddDivideBy(list[index] ?? ddOf(1), index + 1)],
  [ddOf(1)],
);
/** cₙ = 1/(n!(2n + 1)). */
const COEFFICIENTS = INVERSE_FACTORIALS.map((inverse, n) => ddDivideBy(inverse, 2 * n + 1));
const COEFFICIENT_HIS = Float64Array.from(COEFFICIENTS, ({ hi }) => hi);
const COEFFICIENT_LOS = Float64Array.from(COEFFICIENTS, ({ lo }) => lo);

/** The rounding error of p·q, given its double `product` (Dekker's TwoProduct, without the pair it allocates). */
function productError(p: number, q: number, product: number): number {
  const scaledP = SPLITTER * p;
  const pHigh = scaledP - (scaledP - p);
  const scaledQ = SPLITTER * q;
  const qHigh = scaledQ - (scaledQ - q);
  const pLow = p - pHigh;
  const qLow = q - qHigh;
  return pHigh * qHigh - product + pHigh * qLow + pLow * qHigh + pLow * qLow;
}

/** The rounding error of p + q, given its double `sum` (Knuth's TwoSum, without the pair). */
function sumError(p: number, q: number, sum: number): number {
  const back = sum - p;
  return p - (sum - back) + (q - back);
}

/** Σ cₙwⁿ by Horner's rule, each step ddAdd(cₙ, ddMultiply(w, inner)) in locals: their pairs cost more than the sums. */
function seriesSum(w: DoubleDouble, terms: number): DoubleDouble {
  const inner = { hi: 0, lo: 0 };
  for (let n = terms - 1; n >= 0; n -= 1) {
    const product = w.hi * inner.hi;
    const productLow = productError(w.hi, inner.hi, product) + w.hi * inner.lo + w.lo * inner.hi;
    const scaledHi = product + productLow;
    const scaledLo = productLow - (scaledHi - product);
    const coefficient = COEFFICIENT_HIS[n] ?? 0;
    const sum = coefficient + scaledHi;
    const sumLow = sumError(coefficient, scaledHi, sum) + (COEFFICIENT_LOS[n] ?? 0) + scaledLo;
    inner.hi = sum + sumLow;
    inner.lo = sumLow - (inner.hi - sum);
  }
  return inner;
}

/** A lower bound of Φ(z): ½ from 0 up; below, the larger of ½ − |z|φ(0) and Gordon's φ(x)·x/(1 + x²), x = −z. */
function cdfFloor(z: number): number {
  if (z >= 0) return MEDIAN_MASS;
  const x = -z;
  return Math.max(MEDIAN_MASS - x / ROOT_TWO_PI, (Math.exp(-0.5 * x * x) / ROOT_TWO_PI) * (x / (1 + x * x)));
}

/** The first N ≥ |w| where cN·|w|^N, a bound of the tail from term N on, is at most `limit`. */
function termsFor(halfSquare: number, limit: number): number {
  const state = { n: 0, power: 1 };
  while (state.n < SERIES_TERMS && (state.n < halfSquare || state.power / (2 * state.n + 1) > limit)) {
    state.n += 1;
    state.power *= halfSquare / state.n;
  }
  return state.n;
}

/** The terms summed at z: the first N ≥ |w| where |z|/√(2π)·cN·|w|^N ≤ 2^-107 of the lower bound of Φ(z). */
export const seriesTermCount = (z: number): number => termsFor((z * z) / 2, (TAIL_SHARE * cdfFloor(z) * ROOT_TWO_PI) / Math.abs(z));

/** Φ(z) for |z| ≤ SERIES_REACH, the double nearest the series' double-double sum. */
export function normalCdfSeries(z: number): number {
  const w = ddProduct(z, -z / 2);
  const sum = seriesSum(w, seriesTermCount(z));
  return ddValue(ddAdd(ddOf(MEDIAN_MASS), ddMultiply(INV_ROOT_TWO_PI, ddMultiply(ddOf(z), sum))));
}
