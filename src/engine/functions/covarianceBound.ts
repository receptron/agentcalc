/**
 * Whether a start column has a covariance with a block's score that rounding cannot account for: the test CCA's
 * power method applies before it trusts a start. Pure.
 */

import type { Matrix } from "./matrix-math";

// Rounding in the scaled start, in each product, and in each of the score's per-column terms.
const ROUNDINGS_BEYOND_COLUMNS = 2;

interface Compensated {
  sum: number;
  correction: number;
}

/** Σ values with Neumaier's compensation: off by about ε times the sum plus n·ε² times Σ|values|. */
export function compensatedSum(values: readonly number[]): number {
  const { sum, correction } = values.reduce<Compensated>(
    (running, value) => {
      const next = running.sum + value;
      const lost = Math.abs(running.sum) >= Math.abs(value) ? running.sum - next + value : value - next + running.sum;
      return { sum: next, correction: running.correction + lost };
    },
    { sum: 0, correction: 0 },
  );
  return sum + correction;
}

/** Whether Σᵢ startᵢ · Σⱼ weightⱼ · columnⱼ[i] is larger than rounding in its inputs could leave: (columns + 2) · ε
 *  times Σᵢ |startᵢ| · Σⱼ |weightⱼ · columnⱼ[i]|. The sum is compensated, so the number of rows adds no allowance. */
export function covariancePastRounding(columns: Matrix, weights: readonly number[], start: readonly number[]): boolean {
  const terms = start.map((value, row) => columns.map((column, j) => (weights[j] ?? 0) * (column[row] ?? 0)));
  const products = terms.map((rowTerms, row) => (start[row] ?? 0) * rowTerms.reduce((sum, term) => sum + term, 0));
  const magnitude = terms.reduce((sum, rowTerms, row) => sum + Math.abs(start[row] ?? 0) * rowTerms.reduce((inner, term) => inner + Math.abs(term), 0), 0);
  const allowance = (columns.length + ROUNDINGS_BEYOND_COLUMNS) * Number.EPSILON * magnitude;
  return Number.isFinite(magnitude) && Math.abs(compensatedSum(products)) > allowance;
}
