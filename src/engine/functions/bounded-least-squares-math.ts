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

/** A bound on the rounding in each entry of descentOf: max(m, n)·ε·Σᵢ |aᵢⱼ|·(Σₖ |aᵢₖ·xₖ| + |bᵢ|). A gradient entry
 *  no larger is indistinguishable from 0. It scales with b and x, as a fixed tolerance would not. */
function roundingNoise({ a, b }: BoxedProblem, x: number[]): number[] {
  // ε is applied to each term before summing, so magnitudes near the top of the number range cannot overflow the sum.
  const factor = Math.max(a.length, x.length) * Number.EPSILON;
  const rowSize = a.map((row, at) => row.reduce((sum, value, column) => sum + factor * Math.abs(value * (x[column] ?? 0)), factor * Math.abs(b[at] ?? 0)));
  return x.map((_, column) => a.reduce((sum, row, at) => sum + Math.abs(row[column] ?? 0) * (rowSize[at] ?? 0), 0));
}

/** Where each variable starts: 0, or the bound nearest it when the box excludes 0. Starting on a distant bound
 *  would make the free solution cancel against it and lose its digits. */
function startingSet({ lower, upper }: BoxedProblem): ActiveSet {
  const side = lower.map((low, at): Side => (low > 0 ? "lower" : (upper[at] ?? Infinity) < 0 ? "upper" : "free"));
  return { x: side.map((place, at) => (place === "lower" ? (lower[at] ?? 0) : place === "upper" ? (upper[at] ?? 0) : 0)), side };
}

/** The free variables' least squares with the bound ones held: their values, in the order of `free`. */
function freeSolution(problem: BoxedProblem, { x, side }: ActiveSet, free: number[]): number[] | SpreadsheetError {
  if (free.length === 0) return [];
  const held = x.map((value, at) => (side[at] === "free" ? 0 : value));
  const target = residualOf(problem, held);
  const columns = problem.a.map((row) => free.map((column) => row[column] ?? 0));
  // numpy lstsq's default cut-off, max(m, n)·ε, not the pseudo-inverse's stricter one.
  return minimumNormSolution(columns, target, Math.max(columns.length, free.length) * Number.EPSILON);
}

const freeColumns = (side: Side[]): number[] => side.flatMap((place, at) => (place === "free" ? [at] : []));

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

const insideBox = ({ lower, upper }: BoxedProblem, column: number, value: number): boolean =>
  value >= (lower[column] ?? -Infinity) && value <= (upper[column] ?? Infinity);

/** x moved toward z on the free variables as far as the box allows. When z lies in the box, the step is whole and x
 *  takes z itself: the share is not trusted for that, since it can round to 1 short of a bound, and x + (z − x)
 *  loses z's digits to cancellation. Otherwise x moves to the first bound met, and each variable that meets it is
 *  fixed exactly on it, as rounding must not leave it a hair inside. */
function steppedSet(problem: BoxedProblem, { x, side }: ActiveSet, free: number[], z: number[]): { set: ActiveSet; whole: boolean } {
  if (free.every((column, at) => insideBox(problem, column, z[at] ?? 0))) {
    return { set: { x: x.map((value, column) => (free.includes(column) ? (z[free.indexOf(column)] ?? value) : value)), side }, whole: true };
  }
  const reaches = free.map((column, at) => reachOf(problem, column, x[column] ?? 0, z[at] ?? 0));
  const share = Math.min(1, ...reaches.map((reach) => reach.share));
  const placed = side.map((place, column): Side => {
    const reach = reaches[free.indexOf(column)];
    return reach !== undefined && reach.share <= share ? reach.toward : place;
  });
  const moved = x.map((value, column) => {
    const at = free.indexOf(column);
    const target = at < 0 ? value : value + share * ((z[at] ?? value) - value);
    return clampedTo(problem, column, placed[column] ?? "free", target);
  });
  return { set: { x: moved, side: placed }, whole: false };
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
  const [descent, noise] = [descentOf(problem, x), roundingNoise(problem, x)];
  const pull = (column: number): number => {
    const place = side[column];
    const into = place === "lower" ? (descent[column] ?? 0) : place === "upper" ? -(descent[column] ?? 0) : 0;
    return tried.has(column) || into <= (noise[column] ?? 0) ? 0 : into;
  };
  return side.reduce((best, _, column) => (pull(column) > 0 && pull(column) > pull(best) ? column : best), -1);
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

/** ‖values‖ without spreading them into one call, which overflows the stack on a long column. */
const euclideanNorm = (values: readonly number[]): number => values.reduce((norm, value) => Math.hypot(norm, value), 0);

/** Each column's power of two at or below its largest |entry|, 1 for a zero column. Dividing by it is exact, leaves
 *  every entry in [1, 2) at the column's largest, and so makes the SVD's rank cut-off blind to column scale. */
function columnScales(a: Matrix, width: number): number[] {
  const largest = (column: number): number => a.reduce((most, row) => Math.max(most, Math.abs(row[column] ?? 0)), 0);
  const exponent = (value: number): number => Math.min(LARGEST_EXPONENT, Math.floor(Math.log2(value)));
  return Array.from({ length: width }, (_, column) => (largest(column) > 0 ? 2 ** exponent(largest(column)) : 1));
}

/** The largest power of two a double holds; log2 of the largest double rounds up to one past it. */
const LARGEST_EXPONENT = 1023;

/** The problem in scaled units, y = scale·x. A bound that overflows on scaling becomes no bound; the answer's own
 *  box check below catches the case where it would have held x back. */
function scaledProblem(a: Matrix, b: number[], lower: number[], upper: number[]): { problem: BoxedProblem; scales: number[] } {
  const scales = columnScales(a, lower.length);
  const scaledBound = (bounds: number[]): number[] => bounds.map((value, column) => value * (scales[column] ?? 1));
  return {
    problem: { a: a.map((row) => row.map((value, column) => value / (scales[column] ?? 1))), b, lower: scaledBound(lower), upper: scaledBound(upper) },
    scales,
  };
}

/** min ‖A·x − b‖ over lower ≤ x ≤ upper: x and the residual norm. A lower bound not below its upper, a value that
 *  is not finite, or an answer that leaves the box or the number range is #NUM!. A bound dropped by overflow that
 *  does not bind is harmless: a minimiser of the looser problem that lies in the box minimises over the box. */
export function boundedLeastSquares(a: Matrix, b: number[], lower: number[], upper: number[]): BoundedFit | SpreadsheetError {
  if (lower.some((low, at) => !(low < (upper[at] ?? Number.NaN)))) return NUM_ERROR;
  if (![...a.flat(), ...b].every(Number.isFinite)) return NUM_ERROR;
  const scaled = scaledProblem(a, b, lower, upper);
  const optimum = optimalSet(scaled.problem);
  if (isSpreadsheetErrorValue(optimum)) return optimum;
  const original = { ...scaled.problem, lower, upper };
  const x = optimum.x.map((value, column) => clampedTo(original, column, optimum.side[column] ?? "free", value / (scaled.scales[column] ?? 1)));
  // From the x answered, not the scaled one: unscaling can round an entry of x away.
  const residualNorm = euclideanNorm(residualOf({ a, b, lower, upper }, x));
  const inBox = x.every((value, at) => Number.isFinite(value) && value >= (lower[at] ?? -Infinity) && value <= (upper[at] ?? Infinity));
  return inBox && Number.isFinite(residualNorm) ? { x, residualNorm } : NUM_ERROR;
}
