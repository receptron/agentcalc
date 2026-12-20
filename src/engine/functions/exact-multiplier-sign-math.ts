/**
 * The exact sign of one multiplier at a vertex: with n independent working normals over n variables, λ solves
 * Nᵀ·λ = −(Q·x + c) uniquely, and Cramer's rule gives the sign of λ_j as sign(det Aⱼ)·sign(det A), A = Nᵀ and Aⱼ
 * with column j replaced by −(Q·x + c). Every double is read bit for bit and every row scaled by a power of two to
 * whole numbers, so the determinants (Bareiss, fraction-free) are exact. Pure.
 */

import { dyadicOf, type Dyadic } from "./dyadic-sum-math";
import type { Matrix } from "./matrix-math";

const product = (left: Dyadic, right: Dyadic): Dyadic => ({ integer: left.integer * right.integer, power: left.power + right.power });

/** The lowest power among the nonzero dyadics, 0 when all are zero. */
const lowestPower = (row: readonly Dyadic[]): number => Math.min(0, ...row.filter((entry) => entry.integer !== 0n).map((entry) => entry.power));

/** The dyadics times one power of two that makes each a whole number, exactly. */
function wholeNumbers(row: readonly Dyadic[]): bigint[] {
  const lowest = lowestPower(row);
  return row.map((entry) => (entry.integer === 0n ? 0n : entry.integer << BigInt(entry.power - lowest)));
}

/** −(Q·x + c)ₖ exactly, as dyadic terms summed at one power. */
function negatedGradientEntry(q: Matrix, c: readonly number[], x: readonly number[], k: number): Dyadic {
  const terms = [...(q[k] ?? []).map((entry, j) => product(dyadicOf(entry), dyadicOf(x[j] ?? 0))), dyadicOf(c[k] ?? 0)];
  const integer = wholeNumbers(terms).reduce((sum, value) => sum + value, 0n);
  return { integer: -integer, power: lowestPower(terms) };
}

/** The exact sign (−1, 0 or 1) of normal·x − rhs for the doubles as stored: 0 only where x lies on the row itself. */
export function residualSign(normal: readonly number[], rhs: number, x: readonly number[]): number {
  const terms = [...normal.map((entry, k) => product(dyadicOf(entry), dyadicOf(x[k] ?? 0))), dyadicOf(-rhs)];
  const residual = wholeNumbers(terms).reduce((sum, value) => sum + value, 0n);
  return residual > 0n ? 1 : residual < 0n ? -1 : 0;
}

/** The sign of det(m) for a square matrix of whole numbers, by Bareiss elimination with row swaps. */
export function determinantSign(m: readonly (readonly bigint[])[]): number {
  const rows = m.map((row) => [...row]);
  const n = rows.length;
  const state = { previous: 1n, sign: 1 };
  for (let k = 0; k < n; k += 1) {
    const pivotAt = rows.findIndex((row, at) => at >= k && (row[k] ?? 0n) !== 0n);
    if (pivotAt < 0) return 0;
    if (pivotAt !== k) {
      [rows[k], rows[pivotAt]] = [rows[pivotAt] ?? [], rows[k] ?? []];
      state.sign = -state.sign;
    }
    eliminateBelow(rows, k, state.previous);
    state.previous = rows[k]?.[k] ?? 1n;
  }
  const last = rows[n - 1]?.[n - 1] ?? 1n;
  return n === 0 ? 1 : state.sign * (last > 0n ? 1 : last < 0n ? -1 : 0);
}

/** One Bareiss step: each entry below and right of pivot k, divided exactly by the previous pivot. */
function eliminateBelow(rows: bigint[][], k: number, previous: bigint): void {
  const pivotRow = rows[k] ?? [];
  const pivot = pivotRow[k] ?? 0n;
  rows.slice(k + 1).forEach((row) => {
    const lead = row[k] ?? 0n;
    row.forEach((value, j) => {
      if (j > k) row[j] = (pivot * value - lead * (pivotRow[j] ?? 0n)) / previous;
    });
    row[k] = 0n;
  });
}

/** The exact sign of λ_j (−1, 0 or 1) for `normals` (one row per working constraint) at x; undefined unless the
 *  normals are n independent rows over n variables. */
export function exactMultiplierSign(normals: Matrix, q: Matrix, c: readonly number[], x: readonly number[], j: number): number | undefined {
  const n = x.length;
  if (normals.length !== n || j < 0 || j >= n) return undefined;
  const right = Array.from({ length: n }, (_, k) => negatedGradientEntry(q, c, x, k));
  const rowsWith = (replaced: number | undefined): bigint[][] =>
    Array.from({ length: n }, (_, k) => wholeNumbers([...normals.map((normal, i) => (i === replaced ? (right[k] ?? dyadicOf(0)) : dyadicOf(normal[k] ?? 0)))]));
  const whole = determinantSign(rowsWith(undefined));
  return whole === 0 ? undefined : whole * determinantSign(rowsWith(j));
}
