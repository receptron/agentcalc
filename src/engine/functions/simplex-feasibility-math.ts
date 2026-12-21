/**
 * Whether a point meets a linear row, judged in the row's own terms: how far the row's sum passes its right side,
 * against `tolerance` times the larger of its right side and the size of its products, plus (when asked) the error the
 * point's values may carry. No other row's size enters. Products are formed as given; only where one
 * overflows is the row first divided by its largest coefficient or right side. The products are divided by their largest
 * before they are summed; a term that is still not finite cannot be judged and fails. Pure.
 */

import { isBeyondNoise, SURE, sumNoise } from "./simplex-noise-math";
import type { LinearRow } from "./simplex-math";

/** A point and, for each value, its error bound. */
export interface NoisyPoint {
  x: readonly number[];
  noise: readonly number[];
}

/** The row's excess at a point, what it may miss by, and the rounding of evaluating it, in the row's own units. */
export interface RowMiss {
  excess: number;
  allowance: number;
  rounding: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const largest = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** How far the row's sum passes its rhs in the row's direction, 0 when met. */
function excessOf(op: LinearRow["op"], over: number): number {
  if (op === "<=") return Math.max(0, over);
  if (op === ">=") return Math.max(0, -over);
  return Math.abs(over);
}

/** A right side no finite point can pass: +∞ on a `<=` row, −∞ on a `>=` row. */
const isOpenSide = (row: LinearRow): boolean => (row.op === "<=" && row.rhs === Infinity) || (row.op === ">=" && row.rhs === -Infinity);

/** The row divided by its largest coefficient or right side, so no product with a finite value can overflow. */
function unitRow(row: LinearRow): LinearRow {
  const scale = largest([...row.coefficients, row.rhs]);
  const by = scale === 0 ? 1 : scale;
  return { coefficients: row.coefficients.map((value) => value / by), op: row.op, rhs: row.rhs / by };
}

/** The row's products at the point, their errors and its right side: as given when all are finite, else from the row
 *  divided by its largest coefficient or right side, where a tiny product may underflow but none overflows. */
function termsAt(row: LinearRow, point: NoisyPoint): { products: number[]; errors: number[]; rhs: number } {
  const termsOf = (scaled: LinearRow): { products: number[]; errors: number[]; rhs: number } => ({
    products: scaled.coefficients.map((coefficient, at) => coefficient * (point.x[at] ?? 0)),
    errors: scaled.coefficients.map((coefficient, at) => Math.abs(coefficient) * (point.noise[at] ?? 0)),
    rhs: scaled.rhs,
  });
  const given = termsOf(row);
  return [...given.products, ...given.errors].every(Number.isFinite) ? given : termsOf(unitRow(row));
}

const NO_MISS: RowMiss = { excess: 0, allowance: 0, rounding: 0 };

/** The row's excess at the point, what it may miss by, and its evaluation's rounding, in units of its largest term; null
 *  when a term is not finite. */
export function rowMiss(row: LinearRow, point: NoisyPoint, tolerance: number): RowMiss | null {
  const { products, errors, rhs } = termsAt(row, point);
  if (![...products, ...errors].every(Number.isFinite)) return null;
  if (isOpenSide(row)) return NO_MISS;
  if (!Number.isFinite(rhs)) return null;
  const size = largest([...products, rhs]);
  if (size === 0) return NO_MISS;
  const shares = products.map((value) => value / size);
  const allowance = tolerance * Math.max(Math.abs(rhs / size), sum(shares.map(Math.abs))) + SURE * sum(errors.map((value) => value / size));
  const rounding = SURE * sumNoise([...shares, rhs / size], []);
  return { excess: excessOf(row.op, sum(shares) - rhs / size), allowance, rounding };
}

/** Whether the point, whose values carry the error bounds in it, meets the row in its own terms. */
export function meetsRow(row: LinearRow, point: NoisyPoint, tolerance: number): boolean {
  const miss = rowMiss(row, point, tolerance);
  return miss !== null && miss.excess <= miss.allowance;
}

/** Whether the point meets every row, each in its own terms. */
export const meetsEveryRow = (rows: readonly LinearRow[], point: NoisyPoint, tolerance: number): boolean =>
  rows.every((row) => meetsRow(row, point, tolerance));

/** The same rows and point with every error bound set to 0: the row test with no allowance for rounding. */
export const meetsEveryRowExactly = (rows: readonly LinearRow[], x: readonly number[], tolerance: number): boolean =>
  meetsEveryRow(
    rows.map((row) => ({ coefficients: row.coefficients, op: row.op, rhs: row.rhs })),
    { x, noise: [] },
    tolerance,
  );

/** The simplex's former acceptance: phase one's total infeasibility within `tolerance` of the largest |rhs|, at least 1. */
export const totalWithinSlack = (total: number, rows: readonly LinearRow[], tolerance: number): boolean =>
  total <= tolerance * Math.max(1, ...rows.map((row) => Math.abs(row.rhs)));

/** Whether no value is below 0 by more than `tolerance` and SURE times its error bound. */
export const isNonNegative = (point: NoisyPoint, tolerance: number): boolean =>
  point.x.every((value, at) => value >= -(tolerance + SURE * (point.noise[at] ?? 0)));

/** Whether a simplex point counts as feasible: no value below 0 past its rounding, and every row met within its
 *  tolerance alone, or else, where the former total test also accepts it, every row met once each value's and right
 *  side's rounding is allowed. Rounding never admits a point the former test refuses. */
export const isFeasibleEnd = (rows: readonly LinearRow[], point: NoisyPoint, total: number, tolerance: number): boolean =>
  isNonNegative(point, tolerance) &&
  (meetsEveryRowExactly(rows, point.x, tolerance) || (totalWithinSlack(total, rows, tolerance) && meetsEveryRow(rows, point, tolerance)));

/** Whether `next` misses no row by more than `current` does, beyond the rounding of evaluating both: a move that gains
 *  only by leaving a row is no gain. */
export function isNoLooser(rows: readonly LinearRow[], next: readonly number[], current: readonly number[]): boolean {
  return rows.every((row) => {
    const after = rowMiss(row, { x: next, noise: [] }, 0);
    const before = rowMiss(row, { x: current, noise: [] }, 0);
    if (after === null) return false;
    return before === null || after.excess <= before.excess + after.rounding + before.rounding;
  });
}

/** Whether moving along `direction` keeps the row within `tolerance` of the size of its terms. */
function holdsAlong(row: LinearRow, direction: readonly number[], tolerance: number): boolean {
  const terms = row.coefficients.map((coefficient, at) => coefficient * (direction[at] ?? 0));
  if (!terms.every(Number.isFinite)) return false;
  const change = sum(terms);
  const room = tolerance * sum(terms.map(Math.abs));
  if (row.op === "<=") return change <= room;
  if (row.op === ">=") return change >= -room;
  return Math.abs(change) <= room;
}

/** Whether `direction` is a sure ray of the program: finite, not below 0, keeping every row, and surely gaining. */
export function isSureRay(rows: readonly LinearRow[], objective: readonly number[], direction: readonly number[], tolerance: number): boolean {
  const most = largest(direction);
  if (!direction.every(Number.isFinite) || most === 0 || direction.some((value) => value < -tolerance * most)) return false;
  const gains = objective.map((cost, at) => cost * (direction[at] ?? 0));
  return rows.every((row) => holdsAlong(row, direction, tolerance)) && isBeyondNoise(sum(gains), sumNoise(gains, []));
}
