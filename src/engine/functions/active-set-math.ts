/**
 * A primal active-set search (Nocedal and Wright, Algorithm 16.3) for minimising ½·xᵀ·Q·x + c·x, Q positive
 * semidefinite, over rows normal·x ≤ rhs (or = rhs), from a point that meets them. QUADPROG runs it twice: once on
 * the feasibility program that finds such a point, once on the program itself. Ties go to the lowest-numbered
 * constraint (Bland's rule) against cycling on degenerate steps; a cycle through several rows at one point can still
 * run to the move budget. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { largestMagnitude } from "./equilibration";
import { dot } from "./linear-algebra-math";
import { LINEAR_WORK_BUDGET } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import {
  carried,
  gradientNoise,
  isIndependent,
  isStationary,
  nullSpace,
  productNoise,
  sumOfProducts,
  reducedGradient,
  ROUNDING_SHARE,
  subspaceStep,
  times,
  workingMultipliers,
  type Curvature,
  type NoisyGradient,
  type SubspaceStep,
} from "./quadratic-step-math";
import { exactMultiplierSign, isExactlyOn } from "./exact-multiplier-sign-math";
import { isRoundingRelease, type BlockingShare } from "./rounding-release-math";

/** normal·x ≤ rhs, or = rhs for an equality; a box's row names its variable and bound, so x can be set to it. */
export interface Constraint {
  normal: number[];
  rhs: number;
  equality: boolean;
  bound?: { variable: number; value: number };
}

export interface ActiveSetProblem extends Curvature {
  c: number[];
  constraints: Constraint[];
}

/** A point and, per entry, a bound on the rounding its moves have left in it. */
export interface Point {
  x: number[];
  drift: number[];
}

/** Where the search is: the point, the constraints held at equality, and whether x minimises over them; the
 *  constraint the last move released, and those whose release was undone as rounding in this working set. */
export interface SearchState extends Point {
  working: number[];
  atMinimum: boolean;
  released?: number;
  keptOnRounding: number[];
}

// Moves the search may make per constraint and variable before it is #NUM!: an active-set search takes a few per
// constraint, so only cycling reaches this.
const MOVES_PER_ROW = 50;

/** The moves the search may make: MOVES_PER_ROW per constraint and variable, and no more than the work budget LINPROG
 *  has, each move counted as the n²·(n + constraints) cells its null space, reduced Hessian and blocking test touch. */
function moveBudget(n: number, constraints: number): number {
  const cellsPerMove = n * n * (n + constraints);
  return Math.min(MOVES_PER_ROW * (constraints + n + 1), Math.floor(LINEAR_WORK_BUDGET / Math.max(1, cellsPerMove)));
}

/** How far normal·x − rhs can be from its exact value at the point: ROUNDING_SHARE of its own terms, and the point's
 *  drift carried through the normal. */
export const constraintNoise = (constraint: Constraint, point: Point): number =>
  productNoise(constraint.normal, point.x) + ROUNDING_SHARE * Math.abs(constraint.rhs) + carried(constraint.normal, point.drift);

const normalsOf = (problem: ActiveSetProblem, working: readonly number[]): Matrix => working.map((index) => problem.constraints[index]?.normal ?? []);
const gradientAt = (problem: ActiveSetProblem, x: readonly number[]): number[] => times(problem.q, x).map((value, at) => value + (problem.c[at] ?? 0));

/** The gradient at the point with its part along the working normals taken out, and its rounding. */
const reducedAt = (problem: ActiveSetProblem, normals: Matrix, point: Point): NoisyGradient | SpreadsheetError =>
  reducedGradient(normals, { gradient: gradientAt(problem, point.x), noise: gradientNoise(problem, problem.c, point.x) });

/** The constraints the search starts holding: equalities, then those met with equality within the rounding of their own
 *  terms at the point, each only if independent of those before it. Drift does not make one active: a row the drift
 *  could reach may still be well clear of x, and one x really sits on is met by the first step toward it (length 0). */
function startingSet(problem: ActiveSetProblem, point: Point): number[] {
  const isActive = (constraint: Constraint): boolean =>
    constraint.equality ||
    Math.abs(dot(constraint.normal, point.x) - constraint.rhs) <= productNoise(constraint.normal, point.x) + ROUNDING_SHARE * Math.abs(constraint.rhs);
  return problem.constraints.reduce<number[]>((working, constraint, index) => {
    if (!isActive(constraint)) return working;
    return isIndependent(normalsOf(problem, working), constraint.normal) ? [...working, index] : working;
  }, []);
}

/** Each constraint's multiplier μ at the state, gradient + Σ μ·normal = 0 over the working set as the search reads it
 *  to choose a constraint to leave; 0 for each constraint outside the working set. */
export function constraintMultipliers(problem: ActiveSetProblem, state: SearchState): number[] | SpreadsheetError {
  const noise = gradientNoise(problem, problem.c, state.x);
  const fitted = workingMultipliers(normalsOf(problem, state.working), gradientAt(problem, state.x), noise);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  return problem.constraints.map((_, index) => fitted[state.working.indexOf(index)]?.value ?? 0);
}

/** The lowest-numbered working inequality whose multiplier is negative beyond its rounding; none at the optimum. */
function leavingConstraint(problem: ActiveSetProblem, state: SearchState): number | undefined | SpreadsheetError {
  const noise = gradientNoise(problem, problem.c, state.x);
  const multipliers = workingMultipliers(normalsOf(problem, state.working), gradientAt(problem, state.x), noise);
  if (isSpreadsheetErrorValue(multipliers)) return multipliers;
  const leaving = state.working.filter((index, at) => {
    const multiplier = multipliers[at];
    if (state.keptOnRounding.includes(index)) return false;
    return problem.constraints[index]?.equality === false && multiplier !== undefined && multiplier.value < -multiplier.noise;
  });
  return leaving.length === 0 ? undefined : Math.min(...leaving);
}

// A direction or a blocking distance is exact to a few ε of its largest term.
const DIRECTION_SHARE = 64 * Number.EPSILON;

/** The rounding of normal·direction: a few ε of its terms. The normal is the program's own, exact, so ROUNDING_SHARE
 *  (the search's drift) would discard a genuine blocker whose approach cancels from large terms. */
const approachNoise = (normal: readonly number[], direction: readonly number[]): number => DIRECTION_SHARE * sumOfProducts(normal, direction);

/** The first constraint outside the working set that the step meets beyond rounding, and the share of the step that
 *  reaches it; ties to the lowest-numbered. A constraint dependent on the working set is never met: the step keeps every
 *  working normal level, so any approach it shows is the step's own rounding. */
function firstBlocking(problem: ActiveSetProblem, state: SearchState, direction: readonly number[]): BlockingShare | undefined {
  const normals = normalsOf(problem, state.working);
  const ratios = problem.constraints.flatMap((constraint, index) => {
    const approach = dot(constraint.normal, direction);
    if (state.working.includes(index) || !(approach > approachNoise(constraint.normal, direction))) return [];
    const lengthNoise = (DIRECTION_SHARE * (sumOfProducts(constraint.normal, state.x) + Math.abs(constraint.rhs))) / approach;
    return [{ index, length: Math.max(0, constraint.rhs - dot(constraint.normal, state.x)) / approach, lengthNoise }];
  });
  const independent = ratios.filter(({ index }) => isIndependent(normals, problem.constraints[index]?.normal ?? []));
  return independent.toSorted((left, right) => left.length - right.length || left.index - right.index)[0];
}

/** The point moved `length` (rounded by up to `lengthNoise`) along `direction`: each moved entry's drift grows by
 *  ROUNDING_SHARE of its own sum and step, by the direction's rounding (DIRECTION_SHARE of the largest step entry) and
 *  by the length's rounding along its own entry. An entry the step leaves exactly unmoved keeps its drift: no rounding
 *  reached it. A move of length 0 changes nothing. */
function moved(point: Point, direction: readonly number[], length: number, lengthNoise = 0): Point {
  const step = direction.map((value) => length * value);
  const largestStep = largestMagnitude(step);
  if (largestStep === 0) return point;
  const x = point.x.map((value, at) => value + (step[at] ?? 0));
  const drift = point.drift.map((value, at) => {
    const own = step[at] ?? 0;
    if (own === 0) return value;
    const rounding = ROUNDING_SHARE * (Math.abs(x[at] ?? 0) + Math.abs(own)) + DIRECTION_SHARE * largestStep;
    return value + rounding + lengthNoise * Math.abs(direction[at] ?? 0);
  });
  return { x, drift };
}

/** The point with each variable a working box side holds set to it: x is within rounding of it already, and the
 *  gradient and multipliers must be read where the working set says x is. */
function heldAtBounds(problem: ActiveSetProblem, state: SearchState): number[] {
  return state.working.reduce<number[]>((x, index) => {
    const bound = problem.constraints[index]?.bound;
    return bound === undefined ? x : x.map((value, at) => (at === bound.variable ? bound.value : value));
  }, state.x);
}

/** At a subspace minimum: drop a constraint, or step on if x has drifted off stationary; "optimal" when neither. */
function atMinimum(problem: ActiveSetProblem, state: SearchState): "moved" | "optimal" | SpreadsheetError {
  const normals = normalsOf(problem, state.working);
  const reduced = reducedAt(problem, normals, state);
  if (isSpreadsheetErrorValue(reduced)) return reduced;
  if (!isStationary(nullSpace(normals, state.x.length), reduced.gradient, reduced.noise)) {
    state.atMinimum = false;
    return "moved";
  }
  const leaving = leavingConstraint(problem, state);
  if (isSpreadsheetErrorValue(leaving)) return leaving;
  if (leaving === undefined) return state.keptOnRounding.length === 0 || isExactlyOptimal(problem, state) ? "optimal" : NUM_ERROR;
  Object.assign(state, { working: state.working.filter((index) => index !== leaving), atMinimum: false, released: leaving });
  return "moved";
}

/** The step to where `blocking` stops it, or in full; "unbounded" for a ray none stops. */
function stepTo(problem: ActiveSetProblem, state: SearchState, step: SubspaceStep, blocking: BlockingShare | undefined): "moved" | "unbounded" {
  if (blocking === undefined || (!step.ray && blocking.length >= 1)) {
    if (step.ray) return "unbounded";
    Object.assign(state, { ...moved(state, step.direction, 1), atMinimum: true });
    return "moved";
  }
  Object.assign(state, { ...moved(state, step.direction, blocking.length, blocking.lengthNoise), working: [...state.working, blocking.index] });
  state.x = heldAtBounds(problem, state);
  return "moved";
}

/** Whether, with `released` held again, x is an exact vertex of the working rows and the released row's multiplier is
 *  exactly 0 or more: the release was rounding. A row merely within rounding of x may have real slack, and leaving it a
 *  real descent. */
function isExactlyHeld(problem: ActiveSetProblem, state: SearchState, released: number): boolean {
  const working = [...state.working, released];
  const onEvery = working.every((index) => {
    const constraint = problem.constraints[index];
    return constraint !== undefined && isExactlyOn(constraint.normal, constraint.rhs, state.x);
  });
  if (!onEvery) return false;
  const sign = exactMultiplierSign(normalsOf(problem, working), problem.q, problem.c, state.x, working.length - 1);
  return sign !== undefined && sign >= 0;
}

/** Whether every working inequality's multiplier is exactly 0 or more at x. Only asked after a release was undone, when
 *  the working set is a vertex: the rounded allowance could hide another row's real negative there. */
function isExactlyOptimal(problem: ActiveSetProblem, state: SearchState): boolean {
  const normals = normalsOf(problem, state.working);
  return state.working.every((index, at) => {
    if (problem.constraints[index]?.equality !== false) return true;
    const sign = exactMultiplierSign(normals, problem.q, problem.c, state.x, at);
    return sign !== undefined && sign >= 0;
  });
}

/** The step after a release, or the release undone as rounding (see rounding-release-math.ts): the row is held again
 *  and kept from release while the working set stays the one it was kept in. Any step taken frees every kept row. */
function stepAfterRelease(problem: ActiveSetProblem, state: SearchState, step: SubspaceStep, blocking: BlockingShare | undefined): "moved" | "unbounded" {
  const released = state.released;
  state.released = undefined;
  if (released !== undefined && isRoundingRelease(released, blocking, step.ray) && isExactlyHeld(problem, state, released)) {
    Object.assign(state, { working: [...state.working, released], keptOnRounding: [...state.keptOnRounding, released], atMinimum: true });
    return "moved";
  }
  state.keptOnRounding = [];
  return stepTo(problem, state, step, blocking);
}

/** One move: at a subspace minimum see atMinimum, else step until a constraint blocks; "unbounded" for a ray none stops. */
function advance(problem: ActiveSetProblem, state: SearchState): "moved" | "optimal" | "unbounded" | SpreadsheetError {
  if (state.atMinimum) return atMinimum(problem, state);
  const normals = normalsOf(problem, state.working);
  const reduced = reducedAt(problem, normals, state);
  if (isSpreadsheetErrorValue(reduced)) return reduced;
  const step = subspaceStep(problem, nullSpace(normals, state.x.length), reduced.gradient, reduced.noise);
  if (isSpreadsheetErrorValue(step)) return step;
  return stepAfterRelease(problem, state, step, firstBlocking(problem, state, step.direction));
}

/** The search from `start`, a point meeting every constraint: x and the constraints held there; "unbounded" when a ray
 *  lowers the objective without end; #NUM! past the move budget. */
export function activeSetSearch(problem: ActiveSetProblem, start: Point): SearchState | "unbounded" | SpreadsheetError {
  const state: SearchState = { ...start, working: startingSet(problem, start), atMinimum: false, keptOnRounding: [] };
  state.x = heldAtBounds(problem, state);
  const moves = moveBudget(start.x.length, problem.constraints.length);
  for (let move = 0; move < moves; move += 1) {
    const outcome = advance(problem, state);
    if (outcome === "optimal") return state;
    if (outcome !== "moved") return outcome;
  }
  return NUM_ERROR;
}
