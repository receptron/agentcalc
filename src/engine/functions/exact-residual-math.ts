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

/** The sum of `terms` rounded once, however they cancel: 1E60 + 1E30 + 1 − 1E30 − 1E60 is 1. */
export function exactSum(terms: readonly number[]): number {
  if (!terms.every(Number.isFinite)) return terms.reduce((sum, term) => sum + term, 0);
  const shift = Math.max(0, scaleExponent(terms) - SAFE_EXPONENT);
  const partials = terms.reduce<number[]>((acc, term) => withTerm(acc, timesPowerOfTwo(term, -shift)), []);
  return timesPowerOfTwo(
    partials.reduceRight((sum, partial) => sum + partial, 0),
    shift,
  );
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
