/** Feasibility and KKT checks on a QUADPROG answer, shared by the reference and the scale tests. */

import assert from "node:assert/strict";
import { boundedLeastSquares } from "../../src/engine/functions/bounded-least-squares-math.ts";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { dot, times, transposed } from "./quadraticProgramGenerator.ts";

export const SLACK = 1e-9;

export const objective = (problem: QuadraticProgramSpec, x: readonly number[]): number => dot(x, times(problem.q, x)) / 2 + dot(problem.c, x);

export const scaleOf = (problem: QuadraticProgramSpec, x: readonly number[]): number =>
  Math.max(1, ...problem.q.flat().map(Math.abs), ...problem.c.map(Math.abs)) * Math.max(1, ...x.map(Math.abs)) * x.length;

/** x meets every row within rounding, and its box within `boxSlack` (0: exactly). */
export function checkFeasible(problem: QuadraticProgramSpec, x: readonly number[], scale: number, label: string, boxSlack = 0): void {
  problem.inequalities.coefficients.forEach((row, at) => assert.ok(dot(row, x) <= (problem.inequalities.rhs[at] ?? 0) + SLACK * scale, `${label} row ${at}`));
  problem.equalities.coefficients.forEach((row, at) =>
    assert.ok(Math.abs(dot(row, x) - (problem.equalities.rhs[at] ?? 0)) <= SLACK * scale, `${label} equality ${at}`),
  );
  problem.bounds.forEach((bound, at) =>
    assert.ok((x[at] ?? 0) >= bound.lower - boxSlack && (x[at] ?? 0) <= bound.upper + boxSlack, `${label} x${at} in its box`),
  );
}

/** The KKT conditions at x: −(Q·x + c) is a combination of the active normals, ≥ 0 on inequalities, by NNLS. A box
 *  side is active within `boxSlack` of x (0: x equals it). */
export function checkStationary(problem: QuadraticProgramSpec, x: readonly number[], scale: number, label: string, boxSlack = 0): void {
  const n = x.length;
  const isActive = (row: readonly number[], rhs: number): boolean => Math.abs(dot(row, x) - rhs) <= SLACK * scale;
  const inequalityNormals = problem.inequalities.coefficients.filter((row, at) => isActive(row, problem.inequalities.rhs[at] ?? 0));
  const unit = (at: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
  const held = (value: number, side: number): boolean => Math.abs(value - side) <= boxSlack;
  const boxNormals = problem.bounds.flatMap((bound, at) => [
    ...(held(x[at] ?? 0, bound.lower) ? [unit(at, -1)] : []),
    ...(held(x[at] ?? 0, bound.upper) ? [unit(at, 1)] : []),
  ]);
  const signed = problem.equalities.coefficients.flatMap((row) => [row, row.map((value) => -value)]);
  const normals = [...inequalityNormals, ...boxNormals, ...signed];
  const gradient = times(problem.q, x).map((value, at) => -(value + (problem.c[at] ?? 0)));
  const residual =
    normals.length === 0
      ? Math.hypot(...gradient)
      : boundedLeastSquares(
          transposed(normals, n),
          gradient,
          normals.map(() => 0),
          normals.map(() => Infinity),
        );
  const norm = typeof residual === "number" ? residual : isSpreadsheetErrorValue(residual) ? Infinity : residual.residualNorm;
  assert.ok(norm <= SLACK * scale, `${label} KKT residual ${norm}`);
}
