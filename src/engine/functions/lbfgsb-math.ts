/**
 * scipy 1.18.1's L-BFGS-B (lbfgsb.c and _lbfgsb_py.py) on a problem without bounds, as scipy.optimize.minimize runs it
 * with its defaults (ten corrections, twenty line-search trials, ftol 2.2e-9) and a caller's maxiter and gtol. With no
 * bound the Cauchy point is x − g on an empty memory and is skipped otherwise, so each step is subsm's compact-form
 * solve, then lnsrlb's search with dcsrch. maxfun is left out: at most 1 + maxiter × 2 × maxls evaluations run, well
 * within scipy's default. Pure: f is called with points and nothing else is read.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { dcsrchNext, dcsrchStart, type DcsrchState } from "./dcsrch-math";
import { cholesky, dot, euclidean, transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

export interface ValueAndGradient {
  value: number;
  gradient: number[];
}

export interface LbfgsbSettings {
  maxIterations: number;
  gtol: number;
}

/** Where the search stopped. `value` is scipy's fun: after a failed line search, the last value evaluated, as scipy
 *  returns it, while x goes back to where that search started. */
export interface LbfgsbResult {
  x: number[];
  value: number;
  iterations: number;
  converged: boolean;
}

// maxcor, maxls and ftol: scipy.optimize.minimize's L-BFGS-B defaults.
const MEMORY = 10;
const MAX_LINE_TRIALS = 20;
const FTOL = 2.2204460492503131e-9;
// mainlb's tol is factr·ε, with factr = ftol / ε as _minimize_lbfgsb forms it.
const DECREASE_TOLERANCE = (FTOL / Number.EPSILON) * Number.EPSILON;
// lnsrlb's dcsrch settings, and its step bound without bounds on x.
const LIMITS = { ftol: 1e-3, gtol: 0.9, xtol: 0.1, stpmin: 0, stpmax: 1e10 };

interface Point {
  x: number[];
  value: number;
  gradient: number[];
}

/** One correction pair: s and y, with s·y and s·s as matupd keeps them (from the line search, not recomputed), and its
 *  products with the pairs before it in the memory, as formk and matupd form them, so no product is taken twice. */
interface Pair {
  s: number[];
  y: number[];
  sy: number;
  ss: number;
  /** y·yₖ for each earlier pair k, then y·y. */
  yDotY: number[];
  /** sₖ·y for each earlier pair k, then s·y. */
  sBefore: number[];
  /** s·yₖ for each earlier pair k. */
  sAfter: number[];
  /** sₖ·s for each earlier pair k. */
  ss_: number[];
}

interface Memory {
  pairs: Pair[];
  theta: number;
}

const FRESH: Memory = { pairs: [], theta: 1 };

/** C's fmax, which takes the other operand when one is NaN. */
const fmax = (a: number, b: number): number => (Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.max(a, b));

/** projgr without bounds: the largest gradient magnitude. */
const gradientNorm = (gradient: readonly number[]): number => gradient.reduce((norm, value) => fmax(norm, Math.abs(value)), 0);

/** cauchy on an empty memory: x plus tsum·(−g), tsum the model's minimiser along −g (1 unless g overflows). */
function cauchyPoint({ x, gradient }: Point): number[] {
  const f1 = gradient.reduce((sum, value) => sum - value * value, 0);
  const dtm = -f1 / -f1;
  const tsum = dtm <= 0 ? 0 : dtm;
  return x.map((value, i) => value + tsum * -(gradient[i] ?? 0));
}

/** dtrsm's Uᵀ·x = b, U upper triangular, taking each known term off in turn. */
function solvedTransposed(upper: Matrix, b: readonly number[]): number[] {
  const x: number[] = [];
  b.forEach((value, i) => x.push(x.reduce((temp, known, k) => temp - (upper[k]?.[i] ?? 0) * known, value) / (upper[i]?.[i] ?? 1)));
  return x;
}

/** dtrsm's U·x = b, U upper triangular, column by column from the last. */
function solved(upper: Matrix, b: readonly number[]): number[] {
  const x = [...b];
  x.forEach((_, offset) => {
    const k = x.length - 1 - offset;
    if (x[k] === 0) return;
    x[k] = (x[k] ?? 0) / (upper[k]?.[k] ?? 1);
    upper.slice(0, k).forEach((row, i) => (x[i] = (x[i] ?? 0) - (x[k] ?? 0) * (row[k] ?? 0)));
  });
  return x;
}

/** potrf's upper factor U with UᵀU = a, or undefined where a is not positive definite. */
function upperFactor(a: Matrix): Matrix | undefined {
  const lower = cholesky(a);
  return isSpreadsheetErrorValue(lower) ? undefined : transpose(lower);
}

/** formk without bounds: the upper factor of [[Y'Y/θ + D, −R'], [−R, 0]] by its LEL' blocks, or undefined. */
function middleFactor({ pairs, theta }: Memory): Matrix | undefined {
  const col = pairs.length;
  const yDotY = (i: number, j: number): number => pairs[Math.max(i, j)]?.yDotY[Math.min(i, j)] ?? 0;
  const top = upperFactor(pairs.map((pair, i) => pairs.map((_, j) => yDotY(i, j) / theta + (i === j ? pair.sy : 0))));
  if (!top) return undefined;
  const r = pairs.map((later, j) => pairs.map((_, i) => (j >= i ? (later.sBefore[i] ?? 0) : 0)));
  const across = transpose(transpose(r).map((column) => solvedTransposed(top, column)));
  const bottom = upperFactor(pairs.map((_, i) => pairs.map((__, j) => dot(column(across, i), column(across, j)))));
  if (!bottom) return undefined;
  const zeros = Array.from({ length: col }, () => 0);
  return [...top.map((row, i) => [...row, ...(across[i] ?? [])]), ...bottom.map((row) => [...zeros, ...row])];
}

const column = (matrix: Matrix, at: number): number[] => matrix.map((row) => row[at] ?? 0);

/** subsm without bounds: the minimiser of the compact model from x along −g, or undefined when formk fails. */
function subspacePoint({ x, gradient }: Point, memory: Memory): number[] | undefined {
  const factor = middleFactor(memory);
  if (!factor) return undefined;
  const { pairs, theta } = memory;
  const d = gradient.map((value) => -value);
  const first = solvedTransposed(factor, [...pairs.map((pair) => dot(pair.y, d)), ...pairs.map((pair) => theta * dot(pair.s, d))]);
  const wv = solved(
    factor,
    first.map((value, i) => (i < pairs.length ? -value : value)),
  );
  const stepped = d.map((value, k) =>
    pairs.reduce((sum, pair, j) => sum + ((pair.y[k] ?? 0) * (wv[j] ?? 0)) / theta + (pair.s[k] ?? 0) * (wv[pairs.length + j] ?? 0), value),
  );
  const scale = 1 / theta;
  return x.map((value, k) => value + (stepped[k] ?? 0) * scale);
}

/** The run so far: f, the settings, and the last value evaluated, which scipy reports after a failed search. */
interface Run {
  f: (x: number[]) => ValueAndGradient;
  settings: LbfgsbSettings;
  lastValue: number;
}

const evaluated = (run: Run, x: number[]): Point => {
  const { value, gradient } = run.f(x);
  run.lastValue = value;
  return { x, value, gradient };
};

interface Line {
  from: Point;
  d: number[];
  z: number[];
  dtd: number;
  gdold: number;
}

/** A line search's accepted point, with the step and the slopes matupd reads. */
interface Accepted {
  line: Line;
  point: Point;
  step: number;
  gd: number;
}

/** dcsrch's trials from `state`, the trial at step 1 being z itself; undefined once maxls trials have not settled it. */
function trials(run: Run, line: Line, state: DcsrchState, tried: number): Accepted | undefined {
  if (tried >= MAX_LINE_TRIALS) return undefined;
  const x = state.step === 1 ? line.z : line.d.map((value, i) => state.step * value + (line.from.x[i] ?? 0));
  const point = evaluated(run, x);
  const gd = dot(point.gradient, line.d);
  const outcome = dcsrchNext(state, { value: point.value, slope: gd }, LIMITS);
  if (outcome.done) return { line, point, step: state.step, gd };
  return trials(run, line, outcome.state, tried + 1);
}

/** lnsrlb: from x toward z, the first trial 1/‖d‖ on the first iteration and 1 after; undefined when d is no descent. */
function lineSearch(run: Run, from: Point, z: number[], firstIteration: boolean): Accepted | undefined {
  const d = z.map((value, i) => value - (from.x[i] ?? 0));
  const dnorm = euclidean(d);
  const gdold = dot(from.gradient, d);
  if (gdold >= 0) return undefined;
  const step = firstIteration ? Math.min(1 / dnorm, LIMITS.stpmax) : 1;
  const line = { from, d, z, dtd: dnorm ** 2, gdold };
  return trials(run, line, dcsrchStart({ value: from.value, slope: gdold }, step, LIMITS), 0);
}

/** formt's check: θS'S + L·D⁻¹·L' must factor, else the memory starts afresh. */
function factorsT({ pairs, theta }: Memory): boolean {
  const sy = (i: number, k: number): number => pairs[i]?.sAfter[k] ?? 0;
  const ss = (i: number, j: number): number => (i === j ? (pairs[i]?.ss ?? 0) : (pairs[Math.max(i, j)]?.ss_[Math.min(i, j)] ?? 0));
  const entry = (i: number, j: number): number => {
    const low = Math.min(i, j);
    if (low === 0) return theta * ss(i, j);
    const ddum = Array.from({ length: low }, (_, k) => k).reduce((sum, k) => sum + (sy(i, k) * sy(j, k)) / (pairs[k]?.sy ?? 1), 0);
    return ddum + theta * ss(i, j);
  };
  return upperFactor(pairs.map((_, i) => pairs.map((__, j) => entry(i, j)))) !== undefined;
}

/** matupd after an accepted step, unless the curvature s·y is too small to keep (the update is then skipped). */
function updated(memory: Memory, { line, point, step, gd }: Accepted): Memory {
  const y = point.gradient.map((value, i) => value - (line.from.gradient[i] ?? 0));
  const rr = euclidean(y) ** 2;
  const dr = step === 1 ? gd - line.gdold : (gd - line.gdold) * step;
  const ddum = step === 1 ? -line.gdold : -line.gdold * step;
  if (dr <= Number.EPSILON * ddum) return memory;
  const s = step === 1 ? line.d : line.d.map((value) => step * value);
  const kept = memory.pairs.length < MEMORY ? memory.pairs : memory.pairs.slice(1).map(withoutOldest);
  const pair = paired(kept, s, y, { sy: dr, ss: step === 1 ? line.dtd : step * step * line.dtd });
  const next = { pairs: [...kept, pair], theta: rr / dr };
  return factorsT(next) ? next : FRESH;
}

/** A pair's products once the oldest pair has left the memory. */
const withoutOldest = (pair: Pair): Pair => ({
  ...pair,
  yDotY: pair.yDotY.slice(1),
  sBefore: pair.sBefore.slice(1),
  sAfter: pair.sAfter.slice(1),
  ss_: pair.ss_.slice(1),
});

/** The newest pair with its products against the pairs kept before it. */
function paired(kept: readonly Pair[], s: number[], y: number[], own: { sy: number; ss: number }): Pair {
  return {
    s,
    y,
    ...own,
    yDotY: [...kept.map((pair) => dot(y, pair.y)), dot(y, y)],
    sBefore: [...kept.map((pair) => dot(pair.s, y)), dot(s, y)],
    sAfter: kept.map((pair) => dot(s, pair.y)),
    ss_: kept.map((pair) => dot(pair.s, s)),
  };
}

/** mainlb's stop on a small relative decrease of the value. */
const barelyLowered = (before: number, after: number): boolean => before - after <= DECREASE_TOLERANCE * fmax(fmax(Math.abs(before), Math.abs(after)), 1);

interface State {
  point: Point;
  memory: Memory;
  iterations: number;
}

/** One iteration from `state`, and on until a stop: maxiter is checked first, as scipy's loop checks it, then gtol and
 *  the decrease. A failed search starts the memory afresh, or ends the run when it was already fresh. */
function iterate(run: Run, state: State): LbfgsbResult {
  const { point, memory, iterations } = state;
  const z = memory.pairs.length === 0 ? cauchyPoint(point) : subspacePoint(point, memory);
  if (!z) return iterate(run, { ...state, memory: FRESH });
  const accepted = lineSearch(run, point, z, iterations === 0);
  if (!accepted) {
    if (memory.pairs.length > 0) return iterate(run, { ...state, memory: FRESH });
    return { x: point.x, value: run.lastValue, iterations, converged: false };
  }
  const next = accepted.point;
  const done = (converged: boolean): LbfgsbResult => ({ x: next.x, value: next.value, iterations: iterations + 1, converged });
  if (iterations + 1 >= run.settings.maxIterations) return done(false);
  if (gradientNorm(next.gradient) <= run.settings.gtol || barelyLowered(point.value, next.value)) return done(true);
  return iterate(run, { point: next, memory: updated(memory, accepted), iterations: iterations + 1 });
}

/** A local minimum of f from `start`, as scipy's L-BFGS-B finds it without bounds. */
export function lbfgsb(f: (x: number[]) => ValueAndGradient, start: number[], settings: LbfgsbSettings): LbfgsbResult {
  const run: Run = { f, settings, lastValue: Number.NaN };
  const first = evaluated(run, start);
  if (gradientNorm(first.gradient) <= settings.gtol) return { x: start, value: first.value, iterations: 0, converged: true };
  return iterate(run, { point: first, memory: FRESH, iterations: 0 });
}
