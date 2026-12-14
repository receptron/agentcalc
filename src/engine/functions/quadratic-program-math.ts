/**
 * QUADPROG's program: minimise ½·xᵀ·Q·x + c·x subject to A_ub·x ≤ b_ub, A_eq·x = b_eq and a box per variable, for
 * a symmetric positive semidefinite Q. The active-set search of active-set-math.ts, with the boxes as rows, from the
 * point quadratic-feasibility-math.ts finds. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { activeSetSearch, type Constraint, type SearchState } from "./active-set-math";
import { symmetricEigen } from "./eigen-math";
import { scaleExponent } from "./equilibration";
import { exactDot } from "./exact-residual-math";
import { symmetricPart } from "./linear-algebra-math";
import type { LinearRows, VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { feasibleStart, onEveryRow, unitScaled } from "./quadratic-feasibility-math";
import { DEPENDENCE_SHARE, unitVector, type Curvature } from "./quadratic-step-math";
import { timesPowerOfTwo } from "./scaledNumber";

export interface QuadraticProgramSpec {
  q: Matrix;
  c: number[];
  inequalities: LinearRows;
  equalities: LinearRows;
  bounds: VariableBound[];
}

/** The optimum: x and ½·xᵀ·Q·x + c·x there. */
export interface QuadraticOptimum {
  x: number[];
  fun: number;
}

/** Each finite side of each box as a row naming its variable and bound. */
function boxRows(bounds: readonly VariableBound[]): Constraint[] {
  const n = bounds.length;
  return bounds.flatMap((bound, at): Constraint[] => [
    ...(Number.isFinite(bound.lower)
      ? [{ normal: unitVector(n, at, -1), rhs: -bound.lower, equality: false, bound: { variable: at, value: bound.lower } }]
      : []),
    ...(Number.isFinite(bound.upper) ? [{ normal: unitVector(n, at, 1), rhs: bound.upper, equality: false, bound: { variable: at, value: bound.upper } }] : []),
  ]);
}

/** The equalities, then the inequalities, as rows. */
function programRows(spec: QuadraticProgramSpec): Constraint[] {
  const rows = (given: LinearRows, equality: boolean): Constraint[] => given.coefficients.map((normal, at) => ({ normal, rhs: given.rhs[at] ?? 0, equality }));
  return [...rows(spec.equalities, true), ...rows(spec.inequalities, false)];
}

/** Q's symmetric part and its scale; #VALUE! when Q is not symmetric, #NUM! when it curves down by more than the
 *  eigen solve's rounding (DEPENDENCE_SHARE of its scale). */
function semidefinite(q: Matrix): Curvature | SpreadsheetError {
  const symmetric = symmetricPart(q);
  if (isSpreadsheetErrorValue(symmetric)) return symmetric;
  const eigen = symmetricEigen(symmetric);
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const lowest = eigen.values[0] ?? 0;
  const scale = Math.max(Math.abs(lowest), Math.abs(eigen.values.at(-1) ?? 0));
  return lowest < -DEPENDENCE_SHARE * scale ? NUM_ERROR : { q: symmetric, scale };
}

/** u·v summed exactly with u and v each shifted by a power of two to a largest entry near 1, then shifted back: it
 *  overflows only when the sum does, and terms that cancel cancel exactly. */
function shiftedDot(u: readonly number[], v: readonly number[]): number {
  const uExponent = scaleExponent(u);
  const vExponent = scaleExponent(v);
  const shift = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));
  return timesPowerOfTwo(exactDot(shift(u, uExponent), shift(v, vExponent)), uExponent + vExponent);
}

/** ½·xᵀ·Q·x + c·x as one exact sum, x·(Q·x/2) and c·x together. */
function objectiveAt(q: Matrix, c: readonly number[], x: readonly number[]): number {
  const halfCurvature = q.map((row) => shiftedDot(row, x) / 2);
  return shiftedDot([...x, ...x], [...halfCurvature, ...c]);
}

/** Each variable's box, narrowed to the one value of a box side the working set holds it on. */
function heldBoxes(bounds: readonly VariableBound[], constraints: readonly Constraint[], working: readonly number[]): VariableBound[] {
  const boxes = bounds.map((bound) => ({ ...bound }));
  working.forEach((index) => {
    const bound = constraints[index]?.bound;
    if (bound !== undefined) boxes[bound.variable] = { lower: bound.value, upper: bound.value };
  });
  return boxes;
}

/** x set exactly on each box side the working set holds, the rest kept in their boxes against rounding, then put
 *  back on any row it misses beyond its allowance with those variables kept where they are; and the objective there. */
function optimumOf(
  curvature: Curvature,
  spec: QuadraticProgramSpec,
  rows: readonly Constraint[],
  held: readonly VariableBound[],
  state: SearchState,
): QuadraticOptimum | SpreadsheetError {
  const inBox = state.x.map((value, at) => Math.min(held[at]?.upper ?? Infinity, Math.max(held[at]?.lower ?? -Infinity, value)));
  // The search's directions are exact only to the solve's rounding, which a dependent equality it does not hold can
  // feel far beyond its own terms; the same correction as phase 1 then puts x back on every row.
  const { x } = onEveryRow(rows, held, { x: inBox, drift: state.drift });
  const fun = objectiveAt(curvature.q, spec.c, x);
  return [...x, fun].every(Number.isFinite) ? { x: x.map((value) => value + 0), fun: fun + 0 } : NUM_ERROR;
}

/** The program solved: its optimum; #N/A when infeasible; #NUM! when Q is not positive semidefinite, the program is
 *  unbounded, or a search passes its move budget; #VALUE! when Q is not symmetric. */
export function solveQuadraticProgram(spec: QuadraticProgramSpec): QuadraticOptimum | SpreadsheetError {
  const curvature = semidefinite(spec.q);
  if (isSpreadsheetErrorValue(curvature)) return curvature;
  const boxes = boxRows(spec.bounds);
  const rows = programRows(spec);
  const start = feasibleStart(rows, boxes, spec.bounds);
  if (isSpreadsheetErrorValue(start)) return start;
  // Boxes before the inequalities: where both hold x at the same place, the working set keeps the box and x is set to it.
  const scaled = rows.map(unitScaled);
  const constraints = [...scaled.filter((row) => row.equality), ...boxes, ...scaled.filter((row) => !row.equality)];
  const found = activeSetSearch({ ...curvature, c: spec.c, constraints }, start);
  if (found === "unbounded") return NUM_ERROR;
  if (isSpreadsheetErrorValue(found)) return found;
  return optimumOf(curvature, spec, rows, heldBoxes(spec.bounds, constraints, found.working), found);
}
