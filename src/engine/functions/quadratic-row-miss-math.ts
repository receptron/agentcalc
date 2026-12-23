/**
 * QUADPROG's last check: whether x meets every stated row within ROUNDING_SHARE of the row's terms at x's scale
 * (Σ|aᵢ|·max|xⱼ| + |b|). The search's drift is left out: where nearly dependent rows let it grow to x's own size, a
 * point that meets no row would pass as met. Even a variable with no coefficient in the row sets x's scale. The miss and
 * the allowance are each rounded once, so a miss within a few units of the allowance's last place may go either way. Pure.
 */

import type { Constraint } from "./active-set-math";
import { scaleExponent } from "./equilibration";
import { sumOfProducts } from "./exact-residual-math";
import { ROUNDING_SHARE } from "./quadratic-step-math";
import { timesPowerOfTwo } from "./scaledNumber";

const largest = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** Whether x, shifted by the power of two `xShift` brings it near 1, meets the row: the row is shifted near 1 too and its
 *  right side by both, so both sides of the comparison share one scale and neither overflows nor underflows. */
function meetsAtScale(row: Constraint, x: readonly number[], xShift: number): boolean {
  const rowShift = -scaleExponent([...row.normal, row.rhs]);
  const normal = row.normal.map((value) => timesPowerOfTwo(value, rowShift));
  const rhs = timesPowerOfTwo(row.rhs, rowShift + xShift);
  // A right side past the doubles at x's scale dwarfs the row's terms: an equality misses, an inequality holds by its sign.
  if (!Number.isFinite(rhs)) return !row.equality && rhs > 0;
  const excess = sumOfProducts(-rhs, normal, x);
  const terms = normal.reduce((total, value) => total + Math.abs(value), 0) * largest(x) + Math.abs(rhs);
  const allowed = ROUNDING_SHARE * terms;
  return row.equality ? Math.abs(excess) <= allowed : excess <= allowed;
}

/** Whether x meets every row within the rounding of its terms at x's scale. */
export function meetsEveryRowAtScale(rows: readonly Constraint[], x: readonly number[]): boolean {
  // At x = 0 a row's only term is its right side, which a shift of the row alone could round away.
  if (x.every((value) => value === 0)) return rows.every((row) => (row.equality ? row.rhs === 0 : row.rhs >= 0));
  const xShift = -scaleExponent(x);
  const shifted = x.map((value) => timesPowerOfTwo(value, xShift));
  return rows.every((row) => meetsAtScale(row, shifted, xShift));
}
