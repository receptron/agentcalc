/**
 * A quadratic program rewritten in the coordinates y = Cᵀ·x of its curvature's Cholesky factor Q = C·Cᵀ, where the
 * curvature is the identity: the least-distance form Kraft's LSQ solves. QUADPROG reads curvature below a share of Q's
 * scale as flat, so a Q steep along one direction and shallow along another (as BFGS learns on a steep valley) would
 * read as unbounded; in y every direction has curvature 1. C comes from B's LDLᵀ factors, never from B's entries. Pure.
 */

import type { LinearRows, VariableBound } from "./linear-program-math";
import { identity, type Matrix } from "./matrix-math";
import type { QuadraticProgramSpec } from "./quadratic-program-math";
import { backSubstituted, forwardSubstituted } from "./triangular-solve-math";

/** A program without its curvature, which the factor carries. */
export type UncurvedProgram = Omit<QuadraticProgramSpec, "q">;

const FREE: VariableBound = { lower: -Infinity, upper: Infinity };

/** a·x as a row over y: a·C⁻ᵀ·y, whose coefficients are C⁻¹·a. */
const throughFactor = (lower: Matrix, rows: LinearRows): LinearRows => ({
  coefficients: rows.coefficients.map((row) => forwardSubstituted(lower, row)),
  rhs: rows.rhs,
});

const joined = (first: LinearRows, second: LinearRows): LinearRows => ({
  coefficients: [...first.coefficients, ...second.coefficients],
  rhs: [...first.rhs, ...second.rhs],
});

/** x_k as a row over y. */
const coordinateRow = (lower: Matrix, k: number): number[] =>
  forwardSubstituted(
    lower,
    lower.map((_, j) => (j === k ? 1 : 0)),
  );

/** The box's finite sides as rows over y: x_k ≤ upper and −x_k ≤ −lower; a pinned coordinate is one equality. */
function boxRows(lower: Matrix, bounds: readonly VariableBound[]): { inequalities: LinearRows; equalities: LinearRows } {
  const pinned = bounds.flatMap((side, k) => (side.lower === side.upper ? [k] : []));
  const sides = bounds.flatMap((side, k) => {
    if (side.lower === side.upper) return [];
    const row = coordinateRow(lower, k);
    const upper = Number.isFinite(side.upper) ? [{ row, level: side.upper }] : [];
    const below = Number.isFinite(side.lower) ? [{ row: row.map((entry) => -entry), level: -side.lower }] : [];
    return [...upper, ...below];
  });
  return {
    inequalities: { coefficients: sides.map((side) => side.row), rhs: sides.map((side) => side.level) },
    equalities: { coefficients: pinned.map((k) => coordinateRow(lower, k)), rhs: pinned.map((k) => bounds[k]?.lower ?? 0) },
  };
}

/** The program over y for curvature C·Cᵀ (C lower triangular with a positive diagonal). */
export function factoredProgram(spec: UncurvedProgram, lower: Matrix): QuadraticProgramSpec {
  const box = boxRows(lower, spec.bounds);
  return {
    q: identity(spec.c.length),
    c: forwardSubstituted(lower, spec.c),
    inequalities: joined(throughFactor(lower, spec.inequalities), box.inequalities),
    equalities: joined(throughFactor(lower, spec.equalities), box.equalities),
    bounds: spec.bounds.map(() => FREE),
  };
}

/** x = C⁻ᵀ·y. */
export const unfactored = (lower: Matrix, y: readonly number[]): number[] => backSubstituted(lower, y);
