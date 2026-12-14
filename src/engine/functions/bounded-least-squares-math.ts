/**
 * Least squares with x held in a box, min ‖A·x − b‖ for lower ≤ x ≤ upper, as scipy's lsq_linear(method="bvls")
 * states it; nnls is the box 0..∞. Stark and Parker's bounded-variable least squares, Lawson and Hanson's active set
 * with two-sided bounds: free the variable whose gradient points furthest into the box, solve the free variables'
 * least squares, step back to the nearest bound while that solution leaves the box, and stop when the gradient at
 * every bound points out of it. Exact up to rounding, where scipy's default trust-region method stops near the optimum.
 * x and the bounds stay in the caller's units; the free solve and the gradient shift A's columns, b and the residual
 * by exact powers of two instead.
 * Pure over numbers.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { residualChangeSign } from "./dyadic-sum-math";
import { exactDot, exactResidual, sumOfProducts } from "./exact-residual-math";
import { lowersResidual, residualNorm as normOfResidual } from "./residual-change-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import type { Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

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
  /** Each column's scaleExponent, for working its gradient entry near 1. */
  columnShifts: number[];
}

/** Moves allowed per variable before the search is #NUM!; each move lowers the residual, so this is ample. A variable
 *  set aside costs no move: at most one per variable comes between two moves, since a move clears them. */
const STEPS_PER_VARIABLE = 30;
/** Axis moves of free variables allowed per variable. Near the rank cut-off such moves can make exact progress in a
 *  direction the free solve drops, but only by small steps; past this cap the point reached is answered, not #NUM!. */
const FREE_MOVES_PER_VARIABLE = 30;

const residualOf = ({ a, b }: BoxedProblem, x: number[]): number[] => exactResidual(a, b, x);

interface Gradient {
  /** −∇½‖A·x − b‖², Aᵀ·(b − A·x). */
  descent: number[];
  /** A bound on the rounding in each descent entry; a descent entry no larger is indistinguishable from 0. */
  noise: number[];
  /** Limit (a)'s normwise backward error in each descent entry, ε·‖aⱼ‖·(‖r‖ + ‖b‖ + ‖A‖_F·‖x‖): what A and b
   *  perturbed by ε of their norms can put there. A free variable's descent no larger is not chased: x already
   *  minimises such a perturbed problem, and a bound that shrank with x would chase an optimum at 0 forever. */
  freeNoise: number[];
}

/** ‖values‖₂ without overflow or underflow on the way. */
const normOf = (values: readonly number[]): number => values.reduce((norm, value) => Math.hypot(norm, value), 0);

/** The descent and its rounding bound, each entry times 2^-columnShifts[j], the shift that brings column j's largest
 *  entry into [1, 2): a column of 1E200 against a residual of 1E200 cannot overflow, nor one of 1E-200 underflow. The
 *  residual is not shifted, so a small entry beside a large one keeps its digits. Each descent entry is an exact dot
 *  product rounded once, off by ε/2 of itself, and each residual entry is rounded once, off by ε/2·|rᵢ|; the bound
 *  taken is ε·Σᵢ |aᵢⱼ·rᵢ|, which covers both and does not grow with the number of rows. ε is applied to each term
 *  so the sum cannot overflow. */
function gradientOf(problem: BoxedProblem, x: number[]): Gradient {
  const { a, columnShifts } = problem;
  const factor = Number.EPSILON;
  const residual = residualOf(problem, x);
  const columnOf = (column: number): number[] => a.map((row) => timesPowerOfTwo(row[column] ?? 0, -(columnShifts[column] ?? 0)));
  const columns = x.map((_, column) => columnOf(column));
  const noise = columns.map((entries) => entries.reduce((sum, entry, at) => sum + factor * Math.abs(entry) * Math.abs(residual[at] ?? 0), 0));
  const scale = normOf(residual) + normOf(problem.b) + normOf(a.map(normOf)) * normOf(x);
  const freeNoise = columns.map((entries) => factor * normOf(entries) * scale);
  return { descent: columns.map((entries) => exactDot(entries, residual)), noise, freeNoise };
}

/** Where each variable starts: 0, or the bound nearest it when the box excludes 0. Starting on a distant bound
 *  would make the free solution cancel against it and lose its digits. */
function startingSet({ lower, upper }: BoxedProblem): ActiveSet {
  const side = lower.map((low, at): Side => (low > 0 ? "lower" : (upper[at] ?? Infinity) < 0 ? "upper" : "free"));
  return { x: side.map((place, at) => (place === "lower" ? (lower[at] ?? 0) : place === "upper" ? (upper[at] ?? 0) : 0)), side };
}

/** The free variables' least squares with the bound ones held: their values, in the order of `free`. The target
 *  b − A·x_held is a rounded value, so refinement is told the exact residual of the whole system instead. */
function freeSolution(problem: BoxedProblem, { x, side }: ActiveSet, free: number[]): number[] | SpreadsheetError {
  if (free.length === 0) return [];
  const held = x.map((value, at) => (side[at] === "free" ? 0 : value));
  const places = placesIn(free, x.length);
  const withFree = (z: readonly number[]): number[] => held.map((value, column) => z[places[column] ?? -1] ?? value);
  return leastSquaresSolution(
    problem.a.map((row) => free.map((column) => row[column] ?? 0)),
    residualOf(problem, held),
    (z) => residualOf(problem, withFree(z)),
  );
}

const freeColumns = (side: Side[]): number[] => side.flatMap((place, at) => (place === "free" ? [at] : []));

/** For each variable, its place in `free`, or −1 when it is bound: looked up once rather than searched per variable. */
function placesIn(free: number[], width: number): number[] {
  const places = Array.from({ length: width }, () => -1);
  free.forEach((column, place) => {
    places[column] = place;
  });
  return places;
}

interface Reach {
  /** The share of the way from x to z at which this variable meets the bound it heads for; ∞ when it never does. */
  share: number;
  toward: Side;
}

/** How far one free variable can go toward its value in z before it meets a bound. */
function reachOf({ lower, upper }: BoxedProblem, column: number, from: number, to: number): Reach {
  const toward: Side = to < from ? "lower" : "upper";
  const bound = toward === "lower" ? (lower[column] ?? -Infinity) : (upper[column] ?? Infinity);
  const share = to === from || !Number.isFinite(bound) ? Infinity : Math.max(0, halfGap(bound, from) / halfGap(to, from));
  return { share, toward };
}

/** (to − from) / 2, which cannot overflow where to − from would: halving a normal number is exact. */
const halfGap = (to: number, from: number): number => to / 2 - from / 2;

const clampedTo = ({ lower, upper }: BoxedProblem, column: number, place: Side, value: number): number =>
  place === "lower" ? (lower[column] ?? value) : place === "upper" ? (upper[column] ?? value) : value;

const insideBox = ({ lower, upper }: BoxedProblem, column: number, value: number): boolean =>
  value >= (lower[column] ?? -Infinity) && value <= (upper[column] ?? Infinity);

/** x moved toward z on the free variables as far as the box allows. When z lies in the box, the step is whole and x
 *  takes z itself: the share is not trusted for that, since it can round to 1 short of a bound, and x + (z − x)
 *  loses z's digits to cancellation. Otherwise x moves to the first bound met, and each variable that meets it is
 *  fixed exactly on it, as rounding must not leave it a hair inside. */
function steppedSet(problem: BoxedProblem, { x, side }: ActiveSet, free: number[], z: number[]): { set: ActiveSet; whole: boolean } {
  const places = placesIn(free, x.length);
  if (free.every((column, at) => insideBox(problem, column, z[at] ?? 0))) {
    return { set: { x: x.map((value, column) => z[places[column] ?? -1] ?? value), side }, whole: true };
  }
  const reaches = free.map((column, at) => reachOf(problem, column, x[column] ?? 0, z[at] ?? 0));
  const share = reaches.reduce((least, reach) => Math.min(least, reach.share), 1);
  const placed = side.map((place, column): Side => {
    const reach = reaches[places[column] ?? -1];
    return reach !== undefined && reach.share <= share ? reach.toward : place;
  });
  const moved = x.map((value, column) => {
    const target = z[places[column] ?? -1];
    return clampedTo(problem, column, placed[column] ?? "free", target === undefined ? value : value + 2 * (share * halfGap(target, value)));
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
    // A whole step to a free solution past the largest number leaves no x to take, so the search cannot go on.
    if (step.whole) return state.set.x.every(Number.isFinite) ? state.set : NUM_ERROR;
  }
  return NUM_ERROR;
}

/** The variable whose gradient points furthest into the box in the caller's units, as scipy's bvls picks a bound one,
 *  not one in `tried`; −1 when none does. A free variable counts too while `freeEnters`: an axis move keeps its own
 *  column's gain without re-solving the others, which can leave them off their stationary point. Compared as log2 of
 *  the shifted entry plus its shift, so a gradient past the largest number still ranks. */
function enteringVariable(problem: BoxedProblem, { x, side }: ActiveSet, tried: Set<number>, freeEnters: boolean): number {
  const { descent, noise, freeNoise } = gradientOf(problem, x);
  const pull = (column: number): number => {
    const place = side[column];
    const along = descent[column] ?? 0;
    const into = place === "lower" ? along : place === "upper" ? -along : freeEnters ? Math.abs(along) : 0;
    const floor = (place === "free" ? freeNoise : noise)[column] ?? 0;
    return tried.has(column) || into <= floor ? -Infinity : Math.log2(into) + (problem.columnShifts[column] ?? 0);
  };
  return side.reduce((best, _, column) => (pull(column) > -Infinity && pull(column) > pull(best) ? column : best), -1);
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

/** Whether `next` has a smaller exact residual than `current`. The rounded test settles most moves cheaply; a move whose
 *  gain is within its rounding bound, as when a rounding step of a large free variable rides along, is summed exactly. */
const progresses = (problem: BoxedProblem, current: ActiveSet, next: ActiveSet): boolean =>
  lowersResidual(problem.a, residualOf(problem, current.x), current.x, next.x) ||
  (next.x.every(Number.isFinite) && residualChangeSign(problem.a, problem.b, current.x, next.x) < 0);

/** The set after freeing `column` and solving the free variables, when that moves it inward and lowers the exact
 *  residual; undefined when it does not. In exact arithmetic it always would; a move that rounding alone made inward
 *  may not, and accepting it would let the same active sets recur. */
function freedMove(problem: BoxedProblem, set: ActiveSet, column: number): ActiveSet | SpreadsheetError | undefined {
  const inward = movesInward(problem, set, column);
  if (typeof inward !== "boolean") return inward;
  if (!inward) return undefined;
  const next = settled(problem, { x: set.x, side: set.side.with(column, "free") });
  if (isSpreadsheetErrorValue(next)) return next;
  return progresses(problem, set, next) ? next : undefined;
}

/** `column` alone moved to the least residual along its own axis, held to the box; undefined when it does not move.
 *  Worked on the column shifted near 1, so its squared norm cannot overflow or underflow. */
function alongAxis(problem: BoxedProblem, { x, side }: ActiveSet, column: number): ActiveSet | undefined {
  const shift = problem.columnShifts[column] ?? 0;
  const entries = problem.a.map((row) => timesPowerOfTwo(row[column] ?? 0, -shift));
  const curvature = sumOfProducts(0, entries, entries);
  const from = x[column] ?? 0;
  const target = from + timesPowerOfTwo(exactDot(entries, residualOf(problem, x)) / curvature, -shift);
  const place: Side = target <= (problem.lower[column] ?? -Infinity) ? "lower" : target >= (problem.upper[column] ?? Infinity) ? "upper" : "free";
  const value = clampedTo(problem, column, place, target);
  if (!(curvature > 0) || !Number.isFinite(value) || value === from) return undefined;
  return { x: x.with(column, value), side: side.with(column, place) };
}

/** The fallback when freeing `column` with the others fails: where the others' rounding steps outweigh its gain (a
 *  large free variable re-solved), or their minimum-norm solution leads it out of the box, `column` alone still
 *  lowers the residual. The free variables are then solved again, kept only if that lowers it further. */
function axisMove(problem: BoxedProblem, set: ActiveSet, column: number): ActiveSet | undefined {
  const alone = alongAxis(problem, set, column);
  if (alone === undefined || !progresses(problem, set, alone)) return undefined;
  const resettled = settled(problem, alone);
  return !isSpreadsheetErrorValue(resettled) && progresses(problem, alone, resettled) ? resettled : alone;
}

/** scipy's bvls start: the least squares of all the variables, each held to the box, so a search that would otherwise
 *  free the variables one at a time from their bounds starts near the active set at the optimum. The start of
 *  `startingSet` when that solution is not finite. */
function clippedStart(problem: BoxedProblem): ActiveSet {
  const fallback = startingSet(problem);
  const all = fallback.x.map((_, column) => column);
  const z = freeSolution(problem, { x: fallback.x, side: fallback.side.map((): Side => "free") }, all);
  if (!Array.isArray(z) || !z.every(Number.isFinite)) return fallback;
  const side = z.map((value, column): Side =>
    value <= (problem.lower[column] ?? -Infinity) ? "lower" : value >= (problem.upper[column] ?? Infinity) ? "upper" : "free",
  );
  return { x: z.map((value, column) => clampedTo(problem, column, side[column] ?? "free", value)), side };
}

interface SearchState {
  set: ActiveSet;
  tried: Set<number>;
  /** Moves of a bound variable, against the budget whose end is #NUM!. */
  moves: number;
  /** Axis moves of a free variable, against their own cap, whose end only stops them. */
  freeMoves: number;
}

/** One try of `column`: freed when bound, else moved along its own axis; set aside when neither lowers the residual. */
function tryColumn(problem: BoxedProblem, state: SearchState, column: number): SpreadsheetError | undefined {
  const wasFree = state.set.side[column] === "free";
  const freed = wasFree ? undefined : freedMove(problem, state.set, column);
  if (isSpreadsheetErrorValue(freed)) return freed;
  const next = freed ?? axisMove(problem, state.set, column);
  if (next === undefined) {
    state.tried.add(column);
    return undefined;
  }
  state.set = next;
  state.tried.clear();
  state[wasFree ? "freeMoves" : "moves"] += 1;
  return undefined;
}

/** The active set at the optimum: free one variable at a time until no bound's gradient points into the box. Every
 *  move taken lowers the exact residual, so no set recurs; a variable no move improves is set aside. */
function optimalSet(problem: BoxedProblem): ActiveSet | SpreadsheetError {
  const first = settled(problem, clippedStart(problem));
  if (isSpreadsheetErrorValue(first)) return first;
  const state: SearchState = { set: first, tried: new Set<number>(), moves: 0, freeMoves: 0 };
  const moves = STEPS_PER_VARIABLE * first.x.length;
  const freeMoves = FREE_MOVES_PER_VARIABLE * first.x.length;
  const passes = (moves + freeMoves + 1) * (first.x.length + 1);
  for (let pass = 0; state.moves < moves && pass < passes; pass += 1) {
    const column = enteringVariable(problem, state.set, state.tried, state.freeMoves < freeMoves);
    if (column < 0) return state.set;
    const failed = tryColumn(problem, state, column);
    if (failed !== undefined) return failed;
  }
  return NUM_ERROR;
}

/** min ‖A·x − b‖ over lower ≤ x ≤ upper: x and the residual norm. A lower bound not below its upper, a value that
 *  is not finite, or an answer that leaves the box or the number range is #NUM!. */
export function boundedLeastSquares(a: Matrix, b: number[], lower: number[], upper: number[]): BoundedFit | SpreadsheetError {
  if (lower.some((low, at) => !(low < (upper[at] ?? Number.NaN)))) return NUM_ERROR;
  if (!a.every((row) => row.every(Number.isFinite)) || !b.every(Number.isFinite)) return NUM_ERROR;
  const columnShifts = lower.map((_, column) => scaleExponent(a.map((row) => row[column] ?? 0)));
  const problem = { a, b, lower, upper, columnShifts };
  const optimum = optimalSet(problem);
  if (isSpreadsheetErrorValue(optimum)) return optimum;
  const { x } = optimum;
  const residualNorm = normOfResidual(a, b, x);
  const inBox = x.every((value, at) => Number.isFinite(value) && insideBox(problem, at, value));
  return inBox && Number.isFinite(residualNorm) ? { x, residualNorm } : NUM_ERROR;
}
