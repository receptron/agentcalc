/**
 * INTEGRATE2: the double integral ∫ₐᵇ ∫_g(x)^h(x) f(x, y) dy dx as scipy.integrate.dblquad takes it
 * (through nquad): the inner integral over y by adaptive quadrature at each x the outer quadrature asks
 * for, and as the error the largest estimate any of those quadratures gave. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { integrateFunction, type Quadrature, type Sample } from "./lambda-quadrature-math";
import type { Read } from "./table-args";

/** f(x, y), or the error it answers there. */
export type SurfaceSample = (x: number, y: number) => Read<number>;
/** An inner limit: a number, or a function of x. */
export type InnerLimit = number | Sample;

// Evaluations of f before the search gives up as not converging (#NUM!): each is a LAMBDA call, so this
// bounds how long one formula can run, above what an integrable singularity on an edge (√(xy), √x + √y)
// needs with the 21-point rule at both levels.
export const MAX_SURFACE_EVALUATIONS = 400_000;

/** f counted against the budget: #NUM! once it is spent. */
function budgeted(f: SurfaceSample, meter: WorkMeter): SurfaceSample {
  const spent = { count: 0 };
  return (x, y) => {
    if (spent.count >= MAX_SURFACE_EVALUATIONS) return NUM_ERROR;
    spent.count += 1;
    meter(1);
    return f(x, y);
  };
}

const limitAt = (limit: InnerLimit, x: number): Read<number> => (typeof limit === "number" ? limit : limit(x));

/** ∫ₐᵇ ∫_g(x)^h(x) f(x, y) dy dx, each quadrature to within max(tolerance, tolerance·|I|); the error is the
 *  largest any of them estimated, as nquad reports it. The first failure (an error f or a limit answers, or
 *  #NUM! where a quadrature does not settle or f's evaluations pass MAX_SURFACE_EVALUATIONS) is the answer;
 *  each evaluation of f is told to the meter. */
export function integrateDouble(
  f: SurfaceSample,
  outer: { lower: number; upper: number },
  inner: { lower: InnerLimit; upper: InnerLimit },
  tolerance: number,
  meter: WorkMeter = unmetered,
): Read<Quadrature> {
  const largest = { error: 0 };
  const sample = budgeted(f, meter);
  const innerIntegral: Sample = (x) => {
    const [low, high] = [limitAt(inner.lower, x), limitAt(inner.upper, x)];
    if (isSpreadsheetErrorValue(low)) return low;
    if (isSpreadsheetErrorValue(high)) return high;
    const integral = integrateFunction((y) => sample(x, y), low, high, tolerance);
    if (isSpreadsheetErrorValue(integral)) return integral;
    largest.error = Math.max(largest.error, integral.error);
    return integral.value;
  };
  const total = integrateFunction(innerIntegral, outer.lower, outer.upper, tolerance);
  return isSpreadsheetErrorValue(total) ? total : { value: total.value, error: Math.max(largest.error, total.error) };
}
