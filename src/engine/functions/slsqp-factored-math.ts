/**
 * A quadratic program rewritten in the coordinates y = Lᵀ·x of its curvature's Cholesky factor Q = L·Lᵀ, where the
 * curvature is the identity: the least-distance form Kraft's LSQ solves. QUADPROG reads curvature below a share of Q's
 * scale as flat, so a Q steep along one direction and shallow along another (as BFGS learns on a steep valley) would
 * read as unbounded; in y every direction has curvature 1. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { cholesky } from "./linear-algebra-math";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { identity, type Matrix } from "./matrix-math";
import type { QuadraticProgramSpec } from "./quadratic-program-math";
import { backSubstituted, forwardSubstituted } from "./triangular-solve-math";

/** The program over y, and the factor L that maps its answer back. */
export interface FactoredProgram {
  program: QuadraticProgramSpec;
  lower: Matrix;
}

const FREE: VariableBound = { lower: -Infinity, upper: Infinity };

/** a·x as a row over y: a·L⁻ᵀ·y, whose coefficients are L⁻¹·a. */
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

/** The program over y; Q's Cholesky error (#NUM! where it is not positive definite) when it has no factor. */
export function factoredProgram(spec: QuadraticProgramSpec): FactoredProgram | SpreadsheetError {
  const lower = spec.q.length === 0 ? [] : cholesky(spec.q);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const box = boxRows(lower, spec.bounds);
  const program: QuadraticProgramSpec = {
    q: identity(spec.c.length),
    c: forwardSubstituted(lower, spec.c),
    inequalities: joined(throughFactor(lower, spec.inequalities), box.inequalities),
    equalities: joined(throughFactor(lower, spec.equalities), box.equalities),
    bounds: spec.bounds.map(() => FREE),
  };
  return { program, lower };
}

/** x = L⁻ᵀ·y. */
export const unfactored = (lower: Matrix, y: readonly number[]): number[] => backSubstituted(lower, y);
