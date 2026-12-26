/**
 * Whether a point given exactly as whole-number numerators over one denominator is an exact KKT point of
 * ½·xᵀ·Q·x + c·x over rows normal·x ≤ rhs (or = rhs), with n independent working rows over n variables: every row met,
 * every working row on the point, and every working inequality's multiplier exactly 0 or more. The doubles are read
 * bit for bit and the multipliers' signs come from Cramer's rule over whole numbers, so the answer is exact. Pure.
 */

import { dyadicOf, productOf, type Dyadic } from "./dyadic-sum-math";
import type { ExactRow } from "./exact-kkt-math";
import { determinant, wholeNumbers } from "./exact-multiplier-sign-math";
import type { ExactPoint } from "./exact-vertex-math";
import type { Matrix } from "./matrix-math";

const signOf = (value: bigint): number => (value > 0n ? 1 : value < 0n ? -1 : 0);

const wholeOf = (value: bigint): Dyadic => ({ integer: value, power: 0 });

/** The point with its denominator made positive, so signs read from numerators are the coordinates' own. */
const withPositiveDenominator = (point: ExactPoint): ExactPoint =>
  point.denominator < 0n ? { numerators: point.numerators.map((value) => -value), denominator: -point.denominator } : point;

/** The exact sign of normal·v − rhs, the row scaled by a positive power of two and v's denominator. */
function residualSignAt(row: ExactRow, point: ExactPoint): number {
  const scaled = wholeNumbers([...row.normal, -row.rhs].map(dyadicOf));
  const atNormal = point.numerators.reduce((sum, value, k) => sum + (scaled[k] ?? 0n) * value, 0n);
  return signOf(atNormal + (scaled[point.numerators.length] ?? 0n) * point.denominator);
}

/** Whether the row holds at the point: on it where held or an equality, on or below it otherwise. */
function isMetAt(row: ExactRow, held: boolean, point: ExactPoint): boolean {
  const sign = residualSignAt(row, point);
  return row.equality || held ? sign === 0 : sign <= 0;
}

/** −(Q·v + c), scaled by v's denominator and one positive power of two to whole numbers. */
function negatedGradientAt(q: Matrix, c: readonly number[], point: ExactPoint): bigint[] {
  const n = point.numerators.length;
  const termsOf = (k: number): Dyadic[] => [
    ...point.numerators.map((value, j) => productOf(dyadicOf(q[k]?.[j] ?? 0), wholeOf(value))),
    productOf(dyadicOf(c[k] ?? 0), wholeOf(point.denominator)),
  ];
  const scaled = wholeNumbers(Array.from({ length: n }, (_, k) => termsOf(k)).flat());
  return Array.from({ length: n }, (_, k) => -scaled.slice(k * (n + 1), (k + 1) * (n + 1)).reduce((sum, value) => sum + value, 0n));
}

/** Whether every working inequality's multiplier is exactly 0 or more: Nᵀ·λ = −(Q·v + c), and by Cramer's rule
 *  sign(λⱼ) = sign(det Nⱼ)·sign(det N), Nⱼ with row j replaced by the right-hand side; each row's positive scale
 *  leaves the signs alone. */
function hasNonnegativeMultipliers(rows: readonly ExactRow[], working: readonly number[], q: Matrix, c: readonly number[], point: ExactPoint): boolean {
  const normals = working.map((index) => wholeNumbers((rows[index]?.normal ?? []).map(dyadicOf)));
  const base = signOf(determinant(normals));
  if (base === 0) return false;
  const negatedGradient = negatedGradientAt(q, c, point);
  return working.every((index, j) => rows[index]?.equality !== false || signOf(determinant(normals.with(j, negatedGradient))) * base >= 0);
}

/** Whether `point` is an exact KKT point with `working` as its n active rows (see the header). */
export function isExactKktAt(rows: readonly ExactRow[], working: readonly number[], q: Matrix, c: readonly number[], point: ExactPoint): boolean {
  const positive = withPositiveDenominator(point);
  if (positive.denominator === 0n || working.length !== positive.numerators.length) return false;
  if (!rows.every((row, index) => isMetAt(row, working.includes(index), positive))) return false;
  return hasNonnegativeMultipliers(rows, working, q, c, positive);
}
