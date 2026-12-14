/**
 * QUADPROG's program: minimise ½·xᵀ·Q·x + c·x subject to A_ub·x ≤ b_ub, A_eq·x = b_eq and a box per variable, for
 * a symmetric positive semidefinite Q. A primal active-set search (Nocedal and Wright, Algorithm 16.3) from a feasible
 * point the simplex finds, with the boxes as rows. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import { dot, euclidean, symmetricPart } from "./linear-algebra-math";
import { feasiblePoint, LINEAR_WORK_BUDGET, type LinearRows, type VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { isIndependent, nullSpace, ROUNDING_SHARE, subspaceStep, workingMultipliers, type Curvature } from "./quadratic-step-math";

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

/** normal·x ≤ rhs, or = rhs for an equality; a box's row names its variable and bound, so x can be set to it. */
interface Constraint {
  normal: number[];
  rhs: number;
  equality: boolean;
  bound?: { variable: number; value: number };
}

interface Problem extends Curvature {
  c: number[];
  constraints: Constraint[];
}

/** Where the search is: x, the constraints held at equality, and whether x minimises over them. */
interface SearchState {
  x: number[];
  working: number[];
  atMinimum: boolean;
}

// A start constraint counts as active when its slack is within this share of its size, as the simplex's own tolerance.
const ACTIVE_SHARE = 1e-9;
// Moves the search may make per constraint and variable before it is #NUM!: active-set searches take a few per
// constraint, so only degenerate cycling reaches this.
const MOVES_PER_ROW = 50;

/** The moves the search may make: MOVES_PER_ROW per constraint and variable, and no more than the work budget LINPROG
 *  has, each move counted as the n²·(n + constraints) cells its null space, reduced Hessian and blocking test touch. */
function moveBudget(n: number, constraints: number): number {
  const cellsPerMove = n * n * (n + constraints);
  return Math.min(MOVES_PER_ROW * (constraints + n + 1), Math.floor(LINEAR_WORK_BUDGET / cellsPerMove));
}

const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));
const unit = (n: number, at: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));

/** Every constraint as rows: the equalities, each finite side of each box, then the inequalities. Boxes come before
 *  the inequalities so that, where both hold x at the same place, the working set keeps the box and x is set to it. */
function constraintsOf(spec: QuadraticProgramSpec): Constraint[] {
  const n = spec.c.length;
  const rows = (given: LinearRows, equality: boolean): Constraint[] => given.coefficients.map((normal, at) => ({ normal, rhs: given.rhs[at] ?? 0, equality }));
  const boxes = spec.bounds.flatMap((bound, at): Constraint[] => [
    ...(Number.isFinite(bound.lower) ? [{ normal: unit(n, at, -1), rhs: -bound.lower, equality: false, bound: { variable: at, value: bound.lower } }] : []),
    ...(Number.isFinite(bound.upper) ? [{ normal: unit(n, at, 1), rhs: bound.upper, equality: false, bound: { variable: at, value: bound.upper } }] : []),
  ]);
  return [...rows(spec.equalities, true), ...boxes, ...rows(spec.inequalities, false)];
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

const normalsOf = (problem: Problem, working: readonly number[]): Matrix => working.map((index) => problem.constraints[index]?.normal ?? []);

/** The constraints the search starts holding: equalities, then those active at x, each only if independent of the rest. */
function startingSet(problem: Problem, x: readonly number[]): number[] {
  const size = euclidean(x);
  const isActive = (constraint: Constraint): boolean =>
    constraint.equality ||
    Math.abs(dot(constraint.normal, x) - constraint.rhs) <= ACTIVE_SHARE * (Math.abs(constraint.rhs) + euclidean(constraint.normal) * size);
  return problem.constraints.reduce<number[]>((working, constraint, index) => {
    if (!isActive(constraint)) return working;
    return isIndependent(nullSpace(normalsOf(problem, working), x.length), constraint.normal) ? [...working, index] : working;
  }, []);
}

const gradientAt = (problem: Problem, x: readonly number[]): number[] => times(problem.q, x).map((value, at) => value + (problem.c[at] ?? 0));
const gradientScale = (problem: Problem, x: readonly number[]): number => problem.scale * euclidean(x) + euclidean(problem.c);

/** The working inequality whose multiplier, per unit of its normal, is most negative beyond rounding; none at the optimum. */
function leavingConstraint(problem: Problem, state: SearchState): number | undefined | SpreadsheetError {
  const multipliers = workingMultipliers(normalsOf(problem, state.working), gradientAt(problem, state.x));
  if (isSpreadsheetErrorValue(multipliers)) return multipliers;
  const floor = -ROUNDING_SHARE * gradientScale(problem, state.x);
  const pulls = state.working.map((index, at) => {
    const constraint = problem.constraints[index];
    const pull = constraint === undefined || constraint.equality ? 0 : (multipliers[at] ?? 0) * euclidean(constraint.normal);
    return { index, pull };
  });
  const leaving = pulls.filter(({ pull }) => pull < floor).toSorted((left, right) => left.pull - right.pull)[0];
  return leaving?.index;
}

/** The first constraint outside the working set that the step meets, and the share of the step that reaches it. */
function firstBlocking(problem: Problem, state: SearchState, direction: readonly number[]): { index: number; length: number } | undefined {
  const reach = euclidean(direction);
  const ratios = problem.constraints.flatMap((constraint, index) => {
    const approach = dot(constraint.normal, direction);
    if (state.working.includes(index) || !(approach > ROUNDING_SHARE * euclidean(constraint.normal) * reach)) return [];
    return [{ index, length: Math.max(0, constraint.rhs - dot(constraint.normal, state.x)) / approach }];
  });
  return ratios.toSorted((left, right) => left.length - right.length)[0];
}

const moved = (x: readonly number[], direction: readonly number[], length: number): number[] => x.map((value, at) => value + length * (direction[at] ?? 0));

/** One move: drop a constraint at a subspace minimum, else step until a constraint blocks; "optimal" or #NUM! (unbounded) when done. */
function advance(problem: Problem, state: SearchState): "moved" | "optimal" | SpreadsheetError {
  if (state.atMinimum) {
    const leaving = leavingConstraint(problem, state);
    if (isSpreadsheetErrorValue(leaving)) return leaving;
    if (leaving === undefined) return "optimal";
    Object.assign(state, { working: state.working.filter((index) => index !== leaving), atMinimum: false });
    return "moved";
  }
  const step = subspaceStep(
    problem,
    nullSpace(normalsOf(problem, state.working), state.x.length),
    gradientAt(problem, state.x),
    gradientScale(problem, state.x),
  );
  if (isSpreadsheetErrorValue(step)) return step;
  const blocking = firstBlocking(problem, state, step.direction);
  if (blocking === undefined || (!step.ray && blocking.length >= 1)) {
    if (step.ray) return NUM_ERROR;
    Object.assign(state, { x: moved(state.x, step.direction, 1), atMinimum: true });
    return "moved";
  }
  Object.assign(state, { x: moved(state.x, step.direction, blocking.length), working: [...state.working, blocking.index] });
  return "moved";
}

/** x with each variable whose box side is held set to it exactly, the rest kept in their boxes against rounding, and
 *  the objective there. */
function optimumOf(problem: Problem, bounds: readonly VariableBound[], state: SearchState): QuadraticOptimum | SpreadsheetError {
  const x = state.x.map((value, at) => Math.min(bounds[at]?.upper ?? Infinity, Math.max(bounds[at]?.lower ?? -Infinity, value)));
  state.working.forEach((index) => {
    const bound = problem.constraints[index]?.bound;
    if (bound !== undefined) x[bound.variable] = bound.value;
  });
  const fun = dot(x, times(problem.q, x)) / 2 + dot(problem.c, x);
  return [...x, fun].every(Number.isFinite) ? { x: x.map((value) => value + 0), fun: fun + 0 } : NUM_ERROR;
}

/** The program solved: its optimum; #N/A when infeasible; #NUM! when Q is not positive semidefinite, the program is
 *  unbounded, or the search passes its move budget; #VALUE! when Q is not symmetric. */
export function solveQuadraticProgram(spec: QuadraticProgramSpec): QuadraticOptimum | SpreadsheetError {
  const curvature = semidefinite(spec.q);
  if (isSpreadsheetErrorValue(curvature)) return curvature;
  const start = feasiblePoint(spec);
  if (isSpreadsheetErrorValue(start)) return start;
  const problem: Problem = { ...curvature, c: spec.c, constraints: constraintsOf(spec) };
  const state: SearchState = { x: start, working: startingSet(problem, start), atMinimum: false };
  const moves = moveBudget(start.length, problem.constraints.length);
  for (let move = 0; move < moves; move += 1) {
    const outcome = advance(problem, state);
    if (outcome === "optimal") return optimumOf(problem, spec.bounds, state);
    if (isSpreadsheetErrorValue(outcome)) return outcome;
  }
  return NUM_ERROR;
}
