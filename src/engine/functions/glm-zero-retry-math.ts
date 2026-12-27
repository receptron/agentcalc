/**
 * Which failed count fits GLM retries from coefficients of 0: two columns and no constant, every count lost beside 1,
 * and the rows with a positive count spanning both columns. A recession direction must annihilate every positive
 * count's row, so where those rows span the columns none exists and a finite maximum does. Pure.
 */

import { dyadicOf } from "./dyadic-sum-math";
import { constantEntry } from "./glm-settle-math";

// The columns the retry is bounded to, which a two-row determinant certifies.
const RETRY_COLUMNS = 2;

/** Whether a count is lost beside 1, as the counts far below the doubles' unit are. */
const lostBesideOne = (count: number): boolean => Number.isFinite(count) && count >= 0 && 1 + count === 1;

/** a·d − b·c ≠ 0 exactly, the products formed in BigInt so neither rounds, overflows nor underflows. */
export function crossNonzero(a: number, b: number, c: number, d: number): boolean {
  const [left, right] = [productOf(a, d), productOf(b, c)];
  const power = Math.min(left.power, right.power);
  return left.integer << BigInt(left.power - power) !== right.integer << BigInt(right.power - power);
}

/** x·y exactly as integer · 2^power. */
function productOf(x: number, y: number): { integer: bigint; power: number } {
  const [first, second] = [dyadicOf(x), dyadicOf(y)];
  return { integer: first.integer * second.integer, power: first.power + second.power };
}

/** Whether the design rows of the positive counts span both columns: some row is not parallel to the first nonzero one. */
export function positiveRowsSpan(ys: readonly number[], design: readonly (readonly number[])[]): boolean {
  const [first = [], second = []] = design;
  const rows = ys.flatMap((y, row) => (y > 0 ? [[first[row] ?? 0, second[row] ?? 0]] : []));
  const pivot = rows.find(([x1 = 0, x2 = 0]) => x1 !== 0 || x2 !== 0);
  if (pivot === undefined) return false;
  const [p1 = 0, p2 = 0] = pivot;
  return rows.some(([x1 = 0, x2 = 0]) => crossNonzero(p1, p2, x1, x2));
}

/** Whether a count fit that failed from its usual start is retried from coefficients of 0. */
export function zeroRetryEligible(ys: readonly number[], design: readonly (readonly number[])[]): boolean {
  if (design.length !== RETRY_COLUMNS || constantEntry(design) !== null) return false;
  if (!design.every((column) => column.every(Number.isFinite))) return false;
  return ys.every(lostBesideOne) && positiveRowsSpan(ys, design);
}
