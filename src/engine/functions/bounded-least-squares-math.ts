/**
 * Least squares with x held in a box, min ‖A·x − b‖ for lower ≤ x ≤ upper, as scipy's lsq_linear(method="bvls")
 * states it; nnls is the box 0..∞. Stark and Parker's bounded-variable least squares, Lawson and Hanson's active set
 * with two-sided bounds: free the variable whose gradient points furthest into the box, solve the free variables'
 * least squares, step back to the nearest bound while that solution leaves the box, and stop when the gradient at
 * every bound points out of it. Exact up to rounding, where scipy's default trust-region method stops near the optimum.
 * Pure over numbers.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Matrix } from "./matrix-math";
import { minimumNormSolution } from "./pseudo-inverse-math";

export interface BoundedFit {
  x: number[];
  residualNorm: number;
}

type Side = "free" | "lower" | "upper";

interface ActiveSet {
  x: number[];
  side: Side[];
}

interface BoxedProblem {
  a: Matrix;
  b: number[];
  lower: number[];
  upper: number[];
  /** A gradient entry this small is 0: scipy's nnls default, max(m, n)·‖A‖₁·ε. */
  tolerance: number;
}

/** Outer steps allowed per variable before the search is #NUM!; each step lowers the residual, so this is ample. */
const STEPS_PER_VARIABLE = 30;

const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0);

const residualOf = ({ a, b }: BoxedProblem, x: number[]): number[] => b.map((value, row) => value - dot(a[row] ?? [], x));

/** −∇½‖A·x − b‖², Aᵀ·(b − A·x), one entry per variable. */
const descentOf = (problem: BoxedProblem, x: number[]): number[] => {
  const residual = residualOf(problem, x);
  return x.map((_, column) => problem.a.reduce((sum, row, at) => sum + (row[column] ?? 0) * (residual[at] ?? 0), 0));
};

/** Where each variable starts: on a finite bound (lower first), else free at 0. */
function startingSet({ lower, upper }: BoxedProblem): ActiveSet {
  const side = lower.map((low, at): Side => (Number.isFinite(low) ? "lower" : Number.isFinite(upper[at] ?? Infinity) ? "upper" : "free"));
  return { x: side.map((place, at) => (place === "lower" ? (lower[at] ?? 0) : place === "upper" ? (upper[at] ?? 0) : 0)), side };
}

/** The free variables' least squares with the bound ones held: their values, in the order of `free`. */
function freeSolution(problem: BoxedProblem, { x, side }: ActiveSet, free: number[]): number[] | SpreadsheetError {
  if (free.length === 0) return [];
  const held = x.map((value, at) => (side[at] === "free" ? 0 : value));
  const target = residualOf(problem, held);
  return minimumNormSolution(
    problem.a.map((row) => free.map((column) => row[column] ?? 0)),
    target,
  );
}

const freeColumns = (side: Side[]): number[] => side.flatMap((place, at) => (place === "free" ? [at] : []));

/** How far from x toward z every free variable stays in its box: 1 when all do, else the first bound's share. */
interface Reach {
  /** The share of the way from x to z at which this variable meets the bound it heads for; ∞ when it never does. */
  share: number;
  toward: Side;
}

/** How far one free variable can go toward its value in z before it meets a bound. */
function reachOf({ lower, upper }: BoxedProblem, column: number, from: number, to: number): Reach {
  const toward: Side = to < from ? "lower" : "upper";
  const bound = toward === "lower" ? (lower[column] ?? -Infinity) : (upper[column] ?? Infinity);
  const share = to === from || !Number.isFinite(bound) ? Infinity : Math.max(0, (bound - from) / (to - from));
  return { share, toward };
}

const clampedTo = ({ lower, upper }: BoxedProblem, column: number, place: Side, value: number): number =>
  place === "lower" ? (lower[column] ?? value) : place === "upper" ? (upper[column] ?? value) : value;

/** x moved toward z on the free variables as far as the box allows: all the way when z lies in it, else to the first
 *  bound met, where each variable that meets it is fixed exactly (rounding must not leave it a hair inside). The share
 *  moved is 1 when the step was whole. */
function steppedSet(problem: BoxedProblem, { x, side }: ActiveSet, free: number[], z: number[]): { set: ActiveSet; whole: boolean } {
  const reaches = free.map((column, at) => reachOf(problem, column, x[column] ?? 0, z[at] ?? 0));
  const share = Math.min(1, ...reaches.map((reach) => reach.share));
  const placed = side.map((place, column): Side => {
    const reach = reaches[free.indexOf(column)];
    return reach !== undefined && share < 1 && reach.share <= share ? reach.toward : place;
  });
  const moved = x.map((value, column) => {
    const at = free.indexOf(column);
    const target = at < 0 ? value : value + share * ((z[at] ?? value) - value);
    return clampedTo(problem, column, placed[column] ?? "free", target);
  });
  return { set: { x: moved, side: placed }, whole: share === 1 };
}

/** Solve the free variables, stepping back to a bound until their solution lies in the box. */
function settled(problem: BoxedProblem, start: ActiveSet): ActiveSet | SpreadsheetError {
  const state = { set: start };
  for (let guard = 0; guard <= start.x.length; guard += 1) {
    const free = freeColumns(state.set.side);
    const z = freeSolution(problem, state.set, free);
    if (!Array.isArray(z)) return z;
    const step = steppedSet(problem, state.set, free, z);
    state.set = step.set;
    if (step.whole) return state.set;
  }
  return NUM_ERROR;
}

/** The bound variable whose gradient points furthest into the box, not one in `tried`; −1 when none does. */
function enteringVariable(problem: BoxedProblem, { x, side }: ActiveSet, tried: Set<number>): number {
  const descent = descentOf(problem, x);
  const pull = (column: number): number => {
    const place = side[column];
    const into = place === "lower" ? (descent[column] ?? 0) : place === "upper" ? -(descent[column] ?? 0) : 0;
    return tried.has(column) ? 0 : into;
  };
  return side.reduce((best, _, column) => (pull(column) > problem.tolerance && pull(column) > pull(best) ? column : best), -1);
}

/** Whether freeing `column` moves it into the box: Lawson and Hanson's test, without which rounding can cycle. */
function movesInward(problem: BoxedProblem, set: ActiveSet, column: number): boolean | SpreadsheetError {
  const side = set.side.with(column, "free");
  const free = freeColumns(side);
  const z = freeSolution(problem, { x: set.x, side }, free);
  if (!Array.isArray(z)) return z;
  const [from, to] = [set.x[column] ?? 0, z[free.indexOf(column)] ?? 0];
  return set.side[column] === "lower" ? to > from : to < from;
}

/** The active set at the optimum: free one variable at a time until no bound's gradient points into the box. */
function optimalSet(problem: BoxedProblem): ActiveSet | SpreadsheetError {
  const first = settled(problem, startingSet(problem));
  if (isSpreadsheetErrorValue(first)) return first;
  const state = { set: first, tried: new Set<number>() };
  for (let step = 0; step < STEPS_PER_VARIABLE * first.x.length; step += 1) {
    const column = enteringVariable(problem, state.set, state.tried);
    if (column < 0) return state.set;
    const inward = movesInward(problem, state.set, column);
    if (typeof inward !== "boolean") return inward;
    if (!inward) state.tried.add(column);
    const next = inward ? settled(problem, { x: state.set.x, side: state.set.side.with(column, "free") }) : state.set;
    if (isSpreadsheetErrorValue(next)) return next;
    state.set = next;
    if (inward) state.tried.clear();
  }
  return NUM_ERROR;
}

/** scipy's nnls tolerance on a gradient entry: max(m, n)·‖A‖₁·ε, ‖A‖₁ the largest column sum of |A|. */
function gradientTolerance(a: Matrix, width: number): number {
  const columnSums = Array.from({ length: width }, (_, column) => a.reduce((sum, row) => sum + Math.abs(row[column] ?? 0), 0));
  return Math.max(a.length, width) * Math.max(0, ...columnSums) * Number.EPSILON;
}

/** min ‖A·x − b‖ over lower ≤ x ≤ upper: x and the residual norm. A lower bound not below its upper, or a value
 *  that is not finite, is #NUM!, as scipy refuses them. */
export function boundedLeastSquares(a: Matrix, b: number[], lower: number[], upper: number[]): BoundedFit | SpreadsheetError {
  if (lower.some((low, at) => !(low < (upper[at] ?? Number.NaN)))) return NUM_ERROR;
  if (![...a.flat(), ...b].every(Number.isFinite)) return NUM_ERROR;
  const scales = columnScales(a, lower.length);
  const scaledA = a.map((row) => row.map((value, column) => value / (scales[column] ?? 1)));
  const scaledBound = (bounds: number[]): number[] => bounds.map((value, column) => value * (scales[column] ?? 1));
  const scaled = { a: scaledA, b, lower: scaledBound(lower), upper: scaledBound(upper), tolerance: gradientTolerance(scaledA, lower.length) };
  const optimum = optimalSet(scaled);
  if (isSpreadsheetErrorValue(optimum)) return optimum;
  const x = optimum.x.map((value, column) => clampedTo({ ...scaled, lower, upper }, column, optimum.side[column] ?? "free", value / (scales[column] ?? 1)));
  return { x, residualNorm: Math.hypot(...residualOf(scaled, optimum.x)) };
}

/** Each column's Euclidean norm, 1 for a zero column. Solving in units where every column has norm 1 makes the
 *  gradient tolerance and the SVD's rank cut-off blind to how the columns happen to be scaled. */
function columnScales(a: Matrix, width: number): number[] {
  return Array.from({ length: width }, (_, column) => Math.hypot(...a.map((row) => row[column] ?? 0)) || 1);
}
