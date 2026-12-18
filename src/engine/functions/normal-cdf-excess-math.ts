/**
 * Φ(z) − p for the standard normal at |z| ≤ 4.5, from Φ's Maclaurin series
 * ½ + z/√(2π)·Σ wⁿ/(n!(2n + 1)), w = −z²/2, summed in double-double: the alternating terms cancel, and the
 * difference from p keeps the digits a double Φ rounds away, so a Halley step on it lands on the nearest double. Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddOf, ddProduct, ddValue, type DoubleDouble } from "./double-double-math";

/** 1/√(2π) as a double-double. */
const INV_ROOT_TWO_PI: DoubleDouble = { hi: 0.3989422804014327, lo: -2.49232720227773e-17 };
const MEDIAN_MASS = 0.5;
// Enough that the last term is below a double-double's last digit for |z| ≤ 4.5.
const SERIES_TERMS = 90;

const reciprocalOfOdd = (k: number): DoubleDouble => ddDivideBy(ddOf(1), 2 * k + 1);

/** Σ wⁿ/(n!(2n + 1)) for w = −z²/2, nested from the last term: 1 + w/1·(1/3 + w/2·(1/5 + …)). */
function halfSquareSeries(z: number): DoubleDouble {
  const w = ddProduct(z, -z / 2);
  const indices = Array.from({ length: SERIES_TERMS }, (_, index) => SERIES_TERMS - 1 - index);
  return indices.reduce((inner, k) => ddAdd(reciprocalOfOdd(k), ddDivideBy(ddMultiply(w, inner), k + 1)), reciprocalOfOdd(SERIES_TERMS));
}

/** Φ(z) − p for |z| ≤ 4.5, with the digits a double Φ would round away. */
export function normalCdfExcess(z: number, p: number): number {
  const centred = ddMultiply(INV_ROOT_TWO_PI, ddMultiply(ddOf(z), halfSquareSeries(z)));
  return ddValue(ddAdd(ddAdd(ddOf(MEDIAN_MASS), centred), ddOf(-p)));
}
