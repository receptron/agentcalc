/**
 * Whether a point or a ray satisfies a linear program as it is stated: each row's terms taken as exact and summed, with
 * no allowance but the rounding of that evaluation itself. A product of nonzero operands that overflows, or underflows
 * to 0, cannot be judged, so its row fails. Pure.
 */

import { isBeyondNoise, sumNoise } from "./simplex-noise-math";
import type { LinearRow } from "./simplex-math";

// The evaluation rounds twice: forming and summing the terms, then dividing them by their largest.
const EVALUATION_PASSES = 2;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The terms coefficients · values − rhs in units of their largest; null when a term cannot be judged. */
function sharesAt(coefficients: readonly number[], values: readonly number[], rhs: number): number[] | null {
  const products = coefficients.map((coefficient, at) => coefficient * (values[at] ?? 0));
  const lost = (product: number, at: number): boolean => product === 0 && coefficients[at] !== 0 && (values[at] ?? 0) !== 0;
  if (!Number.isFinite(rhs) || products.some((product, at) => !Number.isFinite(product) || lost(product, at))) return null;
  const terms = [...products, -rhs];
  const size = terms.reduce((most, term) => Math.max(most, Math.abs(term)), 0);
  return size === 0 ? terms : terms.map((term) => term / size);
}

/** Whether terms summing to the row's left side less its right side keep the row's comparison, past their rounding. */
function keeps(op: LinearRow["op"], shares: readonly number[] | null): boolean {
  if (shares === null) return false;
  const total = sum(shares);
  const rounding = EVALUATION_PASSES * sumNoise(shares, []);
  if (op === "<=") return total <= rounding;
  if (op === ">=") return total >= -rounding;
  return Math.abs(total) <= rounding;
}

/** Whether x, taken as exact, meets the row. A right side no finite point can pass is always met. */
export function satisfiesRow(row: LinearRow, x: readonly number[]): boolean {
  if ((row.op === "<=" && row.rhs === Infinity) || (row.op === ">=" && row.rhs === -Infinity)) return true;
  return keeps(row.op, sharesAt(row.coefficients, x, row.rhs));
}

/** Whether x is a point of the program as stated: no value below 0, and every row met. */
export const isCertifiedPoint = (rows: readonly LinearRow[], x: readonly number[]): boolean =>
  x.every((value) => value >= 0) && rows.every((row) => satisfiesRow(row, x));

/** Whether `direction` is a ray of the program as stated: finite, no component below 0 and one above, keeping every row,
 *  and surely gaining. */
export function isCertifiedRay(rows: readonly LinearRow[], objective: readonly number[], direction: readonly number[]): boolean {
  if (!direction.every((value) => Number.isFinite(value) && value >= 0) || !direction.some((value) => value > 0)) return false;
  const gains = objective.map((cost, at) => cost * (direction[at] ?? 0));
  return rows.every((row) => keeps(row.op, sharesAt(row.coefficients, direction, 0))) && isBeyondNoise(sum(gains), sumNoise(gains, []));
}
