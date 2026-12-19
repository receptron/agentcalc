/**
 * Φ(z) − p for the standard normal at |z| ≤ 4.5, from Φ's Maclaurin series
 * ½ + z/√(2π)·Σ wⁿ/(n!(2n + 1)), w = −z²/2, summed in double-double: the alternating terms cancel, and the
 * difference from p keeps the digits a double Φ rounds away. Divided by φ(z), its error is of the order of 1e-10 of a
 * unit of z near |z| = 4.3 (observed up to 1.6e-10, an observed scale, not a bound) and far smaller further in; a root
 * nearer halfway than that may be rounded either way. Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddOf, ddProduct, ddValue, type DoubleDouble } from "./double-double-math";

/** 1/√(2π) as a double-double. */
export const INV_ROOT_TWO_PI: DoubleDouble = { hi: 0.3989422804014327, lo: -2.49232720227773e-17 };
const MEDIAN_MASS = 0.5;
/** The largest |z| the series is summed for. */
export const SERIES_REACH = 4.5;
// Enough that the last term is below a double-double's last digit for |z| ≤ 4.5.
export const SERIES_TERMS = 90;

const reciprocalOfOdd = (k: number): DoubleDouble => ddDivideBy(ddOf(1), 2 * k + 1);
/** Each term's k, from the last, with 1/(2k + 1) as a double-double. */
const TERMS_FROM_LAST = Array.from({ length: SERIES_TERMS }, (_, index) => SERIES_TERMS - 1 - index).map((k) => ({ k, reciprocal: reciprocalOfOdd(k) }));
const LAST_RECIPROCAL = reciprocalOfOdd(SERIES_TERMS);

/** Σ wⁿ/(n!(2n + 1)) for w = −z²/2, nested from the last term: 1 + w/1·(1/3 + w/2·(1/5 + …)). */
function halfSquareSeries(z: number): DoubleDouble {
  const w = ddProduct(z, -z / 2);
  return TERMS_FROM_LAST.reduce((inner, { k, reciprocal }) => ddAdd(reciprocal, ddDivideBy(ddMultiply(w, inner), k + 1)), LAST_RECIPROCAL);
}

/** Φ(z) − p for |z| ≤ 4.5, with the digits a double Φ would round away. */
export function normalCdfExcess(z: number, p: number): number {
  const centred = ddMultiply(INV_ROOT_TWO_PI, ddMultiply(ddOf(z), halfSquareSeries(z)));
  return ddValue(ddAdd(ddAdd(ddOf(MEDIAN_MASS), centred), ddOf(-p)));
}
