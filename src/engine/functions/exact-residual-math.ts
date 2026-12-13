/**
 * y − A·x to nearly working precision however its terms cancel: each product aᵢₖ·xₖ is split into its rounded value
 * and the exact rounding error (Dekker's product, worked on operands first shifted to near 1 so the split cannot
 * overflow), and the row is summed with Neumaier's compensation. The error left is about ε·|rᵢ| plus ε² times the
 * terms' sizes, where a plain dot product leaves ε times the terms' sizes. Pure.
 */

import type { Matrix } from "./matrix-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

// Veltkamp's splitter for doubles, 2^27 + 1: it cuts a 53-bit mantissa into two halves whose products are exact.
const SPLITTER = 134217729;

/** Neumaier's compensated sum: terms that cancel, as 1E20 + 1 − 1E20, keep the small one. */
export function compensatedSum(terms: readonly number[]): number {
  const total = terms.reduce(
    ({ sum, carry }, term) => {
      const next = sum + term;
      const lost = Math.abs(sum) >= Math.abs(term) ? sum - next + term : term - next + sum;
      return { sum: next, carry: carry + lost };
    },
    { sum: 0, carry: 0 },
  );
  return total.sum + total.carry;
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
    compensatedSum([
      value,
      ...(a[row] ?? []).flatMap((entry, column) => {
        const [product, error] = exactProduct(entry, x[column] ?? 0);
        return [-product, -error];
      }),
    ]),
  );
