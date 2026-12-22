/**
 * QUADPROG's program: minimise ½·xᵀ·Q·x + c·x subject to A_ub·x ≤ b_ub, A_eq·x = b_eq and a box per variable, for
 * a symmetric positive semidefinite Q. The active-set search of active-set-math.ts, with the boxes as rows, from the
 * point quadratic-feasibility-math.ts finds. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { activeSetSearch, constraintMultipliers, type ActiveSetProblem, type Constraint, type Point, type SearchState } from "./active-set-math";
import { symmetricEigen } from "./eigen-math";
import { scaleExponent } from "./equilibration";
import { exactDot } from "./exact-residual-math";
import { exactMultipliers } from "./exact-multiplier-sign-math";
import { exactObjective } from "./exact-objective-math";
import { isExactlySemidefinite } from "./exact-semidefinite-math";
import { symmetricPart } from "./linear-algebra-math";
import type { LinearRows, VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { feasibleStart, onEveryRow, scalesLosslessly, unitScaled } from "./quadratic-feasibility-math";
import { ROUNDING_SHARE, unitVector, type Curvature } from "./quadratic-step-math";
import { refinedAtVertex } from "./quadratic-vertex-refinement-math";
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

/** Q's symmetric part and its scale; #VALUE! when Q is not symmetric, #NUM! when it curves down by more than rounding. */
function semidefinite(q: Matrix): Curvature | SpreadsheetError {
  const symmetric = symmetricPart(q);
  if (isSpreadsheetErrorValue(symmetric)) return symmetric;
  const eigen = symmetricEigen(symmetric);
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const lowest = eigen.values[0] ?? 0;
  const scale = Math.max(Math.abs(lowest), Math.abs(eigen.values.at(-1) ?? 0));
  return lowest < -ROUNDING_SHARE * scale ? NUM_ERROR : { q: symmetric, scale };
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
function optimumOf(spec: QuadraticProgramSpec, run: Searched): QuadraticOptimum | SpreadsheetError {
  const state = run.found;
  const held = heldBoxes(spec.bounds, run.problem.constraints, state.working);
  const inBox = state.x.map((value, at) => Math.min(held[at]?.upper ?? Infinity, Math.max(held[at]?.lower ?? -Infinity, value)));
  // The search's directions are exact only to the solve's rounding, which a dependent equality it does not hold can
  // feel far beyond its own terms; the same correction as phase 1 then puts x back on every row.
  const onRows = onEveryRow(run.rows, held, { x: inBox, drift: state.drift });
  const isOptimum = (refined: Point): boolean => !isSpreadsheetErrorValue(answerAt(spec, run, refined.x)) && hasKktMultipliers(spec, run, refined.x);
  return answerAt(spec, run, refinedAtVertex(run.rows, run.problem.constraints, state.working, held, onRows, isOptimum).x);
}

/** Whether the multipliers fitted at x are finite on every row as given and not negative on any inequality or box. */
function hasKktMultipliers(spec: QuadraticProgramSpec, run: Searched, x: number[]): boolean {
  const given = givenMultipliers(spec, { ...run, found: { ...run.found, x } });
  if (isSpreadsheetErrorValue(given)) return false;
  const rows = givenRows(run);
  return given.every((multiplier, at) => Number.isFinite(multiplier) && (rows[at]?.equality === true || multiplier >= 0));
}

/** x and the objective there; #NUM! where either is not finite. */
function answerAt(spec: QuadraticProgramSpec, run: Searched, x: readonly number[]): QuadraticOptimum | SpreadsheetError {
  const fun = run.found.certified === true ? exactObjective(spec.q, spec.c, x) : objectiveAt(run.curvature.q, spec.c, x);
  return [...x, fun].every(Number.isFinite) ? { x: x.map((value) => value + 0), fun: fun + 0 } : NUM_ERROR;
}

/** The search's outcome: the problem it ran on, with the equalities, the boxes and the inequalities as its constraints
 *  in that order, and where it ended. */
interface Searched {
  curvature: Curvature;
  rows: Constraint[];
  boxes: Constraint[];
  problem: ActiveSetProblem;
  found: SearchState;
}

/** Whether the search's program is the given one exactly: Q is the curvature the search uses and is positive
 *  semidefinite exactly, and no row lost a digit to its scaling. Only then is an exact KKT point the minimum. */
const isExactProgram = (spec: QuadraticProgramSpec, q: Matrix, rows: readonly Constraint[]): boolean =>
  spec.q.every((row, i) => row.every((value, j) => value === q[i]?.[j])) && rows.every(scalesLosslessly) && isExactlySemidefinite(q);

/** The answer of `compute`, worked out on the first call only. */
function once(compute: () => boolean): () => boolean {
  const memo: { value?: boolean } = {};
  return () => (memo.value ??= compute());
}

/** How a solve may end. certifyRoundingRelease: a release the search's next step undoes may be answered where x is an
 *  exact KKT point of this program exactly as given (active-set-math.ts); for a caller's own program, not for one a
 *  caller built from another, whose minimum is not the answer it reports. */
export interface SolveOptions {
  certifyRoundingRelease?: boolean;
}

function searched(spec: QuadraticProgramSpec, options: SolveOptions): Searched | SpreadsheetError {
  const curvature = semidefinite(spec.q);
  if (isSpreadsheetErrorValue(curvature)) return curvature;
  const boxes = boxRows(spec.bounds);
  const rows = programRows(spec);
  const start = feasibleStart(rows, boxes, spec.bounds);
  if (isSpreadsheetErrorValue(start)) return start;
  // Boxes before the inequalities: where both hold x at the same place, the working set keeps the box and x is set to it.
  const scaled = rows.map(unitScaled);
  const constraints = [...scaled.filter((row) => row.equality), ...boxes, ...scaled.filter((row) => !row.equality)];
  const problem: ActiveSetProblem = { ...curvature, c: spec.c, constraints };
  if (options.certifyRoundingRelease === true) problem.isExactProgram = once(() => isExactProgram(spec, curvature.q, rows));
  const found = activeSetSearch(problem, start);
  if (found === "unbounded") return NUM_ERROR;
  if (isSpreadsheetErrorValue(found)) return found;
  return { curvature, rows, boxes, problem, found };
}

/** The program solved: its optimum; #N/A when infeasible; #NUM! when Q is not positive semidefinite, the program is
 *  unbounded, or a search passes its move budget; #VALUE! when Q is not symmetric. */
export function solveQuadraticProgram(spec: QuadraticProgramSpec, options: SolveOptions = {}): QuadraticOptimum | SpreadsheetError {
  const run = searched(spec, options);
  return isSpreadsheetErrorValue(run) ? run : optimumOf(spec, run);
}

/** The optimum and each row's multiplier λ, Q·x + c + Σ λᵢ·aᵢ = 0 over the rows the search ends holding (0 elsewhere,
 *  never negative on an inequality), in the spec's order. */
export interface QuadraticOptimumWithMultipliers extends QuadraticOptimum {
  inequalityMultipliers: number[];
  equalityMultipliers: number[];
}

/** solveQuadraticProgram's optimum, with the multipliers of the working set it ends on. */
export function solveQuadraticProgramWithMultipliers(
  spec: QuadraticProgramSpec,
  options: SolveOptions = {},
): QuadraticOptimumWithMultipliers | SpreadsheetError {
  const run = searched(spec, options);
  if (isSpreadsheetErrorValue(run)) return run;
  const optimum = optimumOf(spec, run);
  if (isSpreadsheetErrorValue(optimum)) return optimum;
  // Fitted where the answer is, which a vertex's refinement may have moved from where the search ended.
  const given = givenMultipliers(spec, { ...run, found: { ...run.found, x: optimum.x } });
  if (isSpreadsheetErrorValue(given)) return given;
  const equalities = spec.equalities.coefficients.length;
  const inequalitiesFrom = equalities + run.boxes.length;
  return {
    ...optimum,
    equalityMultipliers: run.rows.slice(0, equalities).map((_, at) => given[at] ?? 0),
    inequalityMultipliers: run.rows.slice(equalities).map((_, at) => Math.max(0, given[inequalitiesFrom + at] ?? 0)),
  };
}

/** Each constraint's multiplier on its row as given, in the search's constraint order. */
function givenMultipliers(spec: QuadraticProgramSpec, run: Searched): number[] | SpreadsheetError {
  if (run.found.certified === true) return certifiedMultipliers(spec, run);
  const multipliers = constraintMultipliers(run.problem, run.found);
  if (isSpreadsheetErrorValue(multipliers)) return multipliers;
  // The search held each row unit-scaled by a power of two; its multiplier on the row as given carries that factor.
  return givenRows(run).map((row, at) => timesPowerOfTwo(multipliers[at] ?? 0, -scaleExponent(row.normal)));
}

/** The rows as given, in the search's constraint order: the equalities, the boxes, the inequalities. */
const givenRows = (run: Searched): Constraint[] => [...run.rows.filter((row) => row.equality), ...run.boxes, ...run.rows.filter((row) => !row.equality)];

/** At a certified point, the exact multipliers of the held rows as given, each rounded once; #NUM! where one rounds
 *  to infinity. */
function certifiedMultipliers(spec: QuadraticProgramSpec, run: Searched): number[] | SpreadsheetError {
  const rows = givenRows(run);
  const { working, x } = run.found;
  const held = exactMultipliers(
    working.map((index) => rows[index]?.normal ?? []),
    spec.q,
    spec.c,
    x,
  );
  if (held === undefined || !held.every(Number.isFinite)) return NUM_ERROR;
  return rows.map((_, index) => held[working.indexOf(index)] ?? 0);
}
