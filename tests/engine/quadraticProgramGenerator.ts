/** Generated QUADPROG programs, shared by the reference and the scale tests. */

import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import type { Random } from "./seededRandom.ts";

export const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0);
export const times = (matrix: number[][], vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));
export const small = (random: Random): number => Math.floor(random() * 11) - 5;
export const drawn = (random: Random, rows: number, columns: number): number[][] =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => small(random)));
export const transposed = (matrix: number[][], columns: number): number[][] => Array.from({ length: columns }, (_, j) => matrix.map((row) => row[j] ?? 0));

/** A program built round a feasible point: Q = BᵀB (rank possibly short), rows the point meets, a box about it. */
export function generatedProblem(random: Random): { problem: QuadraticProgramSpec; point: number[] } {
  const n = 1 + Math.floor(random() * 5);
  const b = drawn(random, Math.floor(random() * (n + 2)), n);
  const q = transposed(b, n).map((row) => transposed(b, n).map((other) => dot(row, other)));
  const point = Array.from({ length: n }, () => Math.floor(random() * 6) - 2);
  const inequalities = drawn(random, Math.floor(random() * 5), n);
  const equalities = drawn(random, Math.floor(random() * Math.min(n, 3)), n);
  const bounds = point.map((value) => ({ lower: value - Math.floor(random() * 3), upper: value + Math.floor(random() * 3) }));
  const slack = (): number => (random() < 1 / 3 ? 0 : 1 + Math.floor(random() * 3));
  return {
    problem: {
      q,
      c: point.map(() => small(random)),
      inequalities: { coefficients: inequalities, rhs: inequalities.map((row) => dot(row, point) + slack()) },
      equalities: { coefficients: equalities, rhs: equalities.map((row) => dot(row, point)) },
      bounds,
    },
    point,
  };
}
