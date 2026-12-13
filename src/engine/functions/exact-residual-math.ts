/**
 * y − A·x to nearly working precision however its terms cancel: each product aᵢₖ·xₖ is split into its rounded value
 * and the exact rounding error (Dekker's product, worked on operands first shifted to near 1 so the split cannot
 * overflow), and the row is summed exactly (Shewchuk's partials, as Python's math.fsum), so rᵢ is rounded once. A
 * plain dot product leaves ε times the terms' sizes. Pure.
 */

import type { Matrix } from "./matrix-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

// Veltkamp's splitter for doubles, 2^27 + 1: it cuts a 53-bit mantissa into two halves whose products are exact.
const SPLITTER = 134217729;
// Terms are shifted down to at most 2^1000 before summing, so no partial sum of them can overflow.
const SAFE_EXPONENT = 1000;

/** The partials, smallest first and none overlapping, whose exact sum is that of `partials` and `term`. */
function withTerm(partials: readonly number[], term: number): number[] {
  const kept: number[] = [];
  const carried = partials.reduce((running, partial) => {
    const [big, small] = Math.abs(running) < Math.abs(partial) ? [partial, running] : [running, partial];
    const high = big + small;
    const low = small - (high - big);
    if (low !== 0) kept.push(low);
    return high;
  }, term);
  kept.push(carried);
  return kept;
}

/** The exact sum of `terms` shifted by 2^-shift, rounded once; not finite when a partial sum overflows. */
function shiftedSum(terms: readonly number[], shift: number): number {
  const partials = terms.reduce<number[]>((acc, term) => withTerm(acc, timesPowerOfTwo(term, -shift)), []);
  return partials.reduceRight((sum, partial) => sum + partial, 0);
}

/** The sum of `terms` rounded once, however they cancel: 1E60 + 1E30 + 1 − 1E30 − 1E60 is 1. Terms are shifted down
 *  only when summing them as they are overflows, since the shift can take the smallest below the smallest number. */
export function exactSum(terms: readonly number[]): number {
  if (!terms.every(Number.isFinite)) return terms.reduce((sum, term) => sum + term, 0);
  const unshifted = shiftedSum(terms, 0);
  if (Number.isFinite(unshifted)) return unshifted;
  const shift = Math.max(0, scaleExponent(terms) - SAFE_EXPONENT);
  return timesPowerOfTwo(shiftedSum(terms, shift), shift);
}

function halves(value: number): [number, number] {
  const spread = SPLITTER * value;
  const high = spread - (spread - value);
  return [high, value - high];
}

/** u·v as [rounded product, rounding error]; the error underflows to 0 only where it is below the smallest number. */
export function exactProduct(u: number, v: number): [number, number] {
  if (u === 0 || v === 0 || !Number.isFinite(u * v)) return [u * v, 0];
  const [uShift, vShift] = [scaleExponent([u]), scaleExponent([v])];
  const [su, sv] = [timesPowerOfTwo(u, -uShift), timesPowerOfTwo(v, -vShift)];
  const product = su * sv;
  const [uHigh, uLow] = halves(su);
  const [vHigh, vLow] = halves(sv);
  const error = uHigh * vHigh - product + uHigh * vLow + uLow * vHigh + uLow * vLow;
  return [u * v, timesPowerOfTwo(error, uShift + vShift)];
}

/** Each product u_k·v_k as its rounded value and exact error, the terms of an exact dot product. */
const productTerms = (u: readonly number[], v: readonly number[]): number[] => u.flatMap((entry, at) => exactProduct(entry, v[at] ?? 0));

/** u·v rounded once. */
export const exactDot = (u: readonly number[], v: readonly number[]): number => exactSum(productTerms(u, v));

/** ‖after‖² − ‖before‖² over the entries that differ, each shifted by 2^-shift, as exact terms. */
const squareChangeTerms = (before: readonly number[], after: readonly number[], shift: number): number[] =>
  after.flatMap((value, at) => {
    const [now, then] = [timesPowerOfTwo(value, -shift), timesPowerOfTwo(before[at] ?? 0, -shift)];
    return [...exactProduct(now, now), ...exactProduct(then, then).map((term) => -term)];
  });

/** The sign of ‖after‖² − ‖before‖², exactly: −1, 0 or 1. Entries that did not change add exactly 0 and are left out,
 *  so a large unchanged entry cannot drown a small change; the rest are shifted so the largest lies in [1, 2), so no
 *  square overflows or, for entries near the smallest number, underflows. A difference hidden by rounding the norms,
 *  as 1E18 + 1 against 1E18, still shows. */
export function squaredNormChange(before: readonly number[], after: readonly number[]): number {
  const changed = after.flatMap((value, at) => (value === before[at] ? [] : [at]));
  const [then, now] = [changed.map((at) => before[at] ?? 0), changed.map((at) => after[at] ?? 0)];
  return Math.sign(exactSum(squareChangeTerms(then, now, scaleExponent([...then, ...now]))));
}

/** y − A·x, one entry per row of A. */
export const exactResidual = (a: Matrix, y: readonly number[], x: readonly number[]): number[] =>
  y.map((value, row) =>
    exactSum([
      value,
      ...(a[row] ?? []).flatMap((entry, column) => {
        const [product, error] = exactProduct(entry, x[column] ?? 0);
        return [-product, -error];
      }),
    ]),
  );
