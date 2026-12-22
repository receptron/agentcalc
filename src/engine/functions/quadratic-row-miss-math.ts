/**
 * QUADPROG's last check: whether x meets every stated row within ROUNDING_SHARE of the row's terms at x's scale
 * (Σ|aᵢ|·max|xⱼ| + |b|). The search's drift is left out: where nearly dependent rows let it grow to x's own size, a
 * point that meets no row would pass as met. Pure.
 */

import type { Constraint } from "./active-set-math";
import { dot } from "./linear-algebra-math";
import { ROUNDING_SHARE } from "./quadratic-step-math";

const largest = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** Whether x meets the row within ROUNDING_SHARE of its terms at x's scale. */
function meetsAtScale(row: Constraint, x: readonly number[]): boolean {
  const excess = dot(row.normal, [...x]) - row.rhs;
  const terms = row.normal.reduce((total, value) => total + Math.abs(value), 0) * largest(x) + Math.abs(row.rhs);
  const allowed = ROUNDING_SHARE * terms;
  return row.equality ? Math.abs(excess) <= allowed : excess <= allowed;
}

/** Whether x meets every row within the rounding of its terms at x's scale. */
export const meetsEveryRowAtScale = (rows: readonly Constraint[], x: readonly number[]): boolean => rows.every((row) => meetsAtScale(row, x));
