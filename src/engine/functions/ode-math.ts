/**
 * Systems of ordinary differential equations dy/dt = f(t, y), integrated as scipy 1.18.1's solve_ivp does
 * with RK45 or DOP853: the same first step, error scale, step-size controller and dense output, so the
 * steps are scipy's. Pure: a derivative function in, a row per time out (or the failure).
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { DOP853, RK45, rungeKuttaStep, type AcceptedStep, type Call, type Scheme } from "./runge-kutta-math";
import type { Read } from "./table-args";

/** The derivatives at (t, y), one per component, or the error the function answers there. */
export type Derivatives = (t: number, y: readonly number[]) => Read<number[]>;

export const ODE_METHODS = ["rk45", "dop853"] as const;
export type OdeMethod = (typeof ODE_METHODS)[number];

export interface OdeOptions {
  method: OdeMethod;
  rtol: number;
  atol: number;
  /** Times to answer at, ordered from t0 towards tf; left out, every step the solver takes is answered. */
  times?: readonly number[];
}

export interface OdeRow {
  t: number;
  y: number[];
}

// Derivative evaluations one solution may spend: a problem that needs more is stiff or blowing up.
export const MAX_EVALUATIONS = 10_000;
// scipy's step-size controller.
const SAFETY = 0.9;
const MIN_FACTOR = 0.2;
const MAX_FACTOR = 10;
// A step below this many spacings between doubles at t fails, as scipy's TOO_SMALL_STEP.
const MIN_STEP_SPACINGS = 10;
// select_initial_step's constants: a norm this small counts as 0, the first guess's share, and its growth cap.
const TINY_NORM = 1e-5;
const FLAT_NORM = 1e-15;
const FIRST_GUESS = 1e-6;
const GUESS_SHARE = 0.01;
const GUESS_GROWTH = 100;
const FLAT_SHRINK = 1e-3;
// scipy raises rtol to 100ε.
const MIN_RTOL = 100 * Number.EPSILON;

const SCHEMES: Readonly<Record<OdeMethod, Scheme>> = { rk45: RK45, dop853: DOP853 };

/** The double next to x in the direction's sign. */
function nextAfter(x: number, direction: number): number {
  if (x === 0) return direction > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
  const view = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  view.setBigUint64(0, x > 0 === direction > 0 ? bits + 1n : bits - 1n);
  return view.getFloat64(0);
}

const rms = (values: readonly number[]): number => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) / Math.sqrt(values.length);

/** The derivative function metered and budgeted: #NUM! once the budget is spent, null for a point that is no finite number. */
function budgeted(f: Derivatives, meter: WorkMeter): Call {
  const spent = { evaluations: 0 };
  return (t, y) => {
    if (!Number.isFinite(t) || !y.every(Number.isFinite)) return null;
    if (spent.evaluations >= MAX_EVALUATIONS) return NUM_ERROR;
    spent.evaluations += 1;
    meter(1);
    return f(t, y);
  };
}

interface Problem {
  scheme: Scheme;
  call: Call;
  tf: number;
  direction: number;
  rtol: number;
  atol: number;
}

/** scipy's select_initial_step: a step from the sizes of y and f at t0, then from f's change over a first guess. */
function initialStep(problem: Problem, t0: number, y0: readonly number[], f0: readonly number[]): Read<number> {
  const { call, direction, rtol, atol, tf } = problem;
  const scale = y0.map((value) => atol + Math.abs(value) * rtol);
  const [d0, d1] = [rms(y0.map((value, i) => value / (scale[i] ?? 1))), rms(f0.map((value, i) => value / (scale[i] ?? 1)))];
  const span = Math.abs(tf - t0);
  const h0 = Math.min(d0 < TINY_NORM || d1 < TINY_NORM ? FIRST_GUESS : (GUESS_SHARE * d0) / d1, span);
  const f1 = call(
    t0 + h0 * direction,
    y0.map((value, i) => value + h0 * direction * (f0[i] ?? 0)),
  );
  if (f1 === null) return NUM_ERROR;
  if (isSpreadsheetErrorValue(f1)) return f1;
  const d2 = rms(f1.map((value, i) => (value - (f0[i] ?? 0)) / (scale[i] ?? 1))) / h0;
  const h1 =
    d1 <= FLAT_NORM && d2 <= FLAT_NORM ? Math.max(FIRST_GUESS, h0 * FLAT_SHRINK) : (GUESS_SHARE / Math.max(d1, d2)) ** (1 / (problem.scheme.errorOrder + 1));
  return Math.min(GUESS_GROWTH * h0, h1, span);
}

interface SolverState {
  t: number;
  y: number[];
  f: number[];
  hAbs: number;
}

/** The step's error norm against scipy's scale atol + max(|y|, |y_new|)·rtol; a step that could not be taken is infinitely wrong. */
function errorNormOf(problem: Problem, y: readonly number[], stepped: { y: number[]; stages: number[][] } | null, h: number): number {
  if (stepped === null) return Infinity;
  const scale = y.map((value, i) => problem.atol + Math.max(Math.abs(value), Math.abs(stepped.y[i] ?? 0)) * problem.rtol);
  const norm = problem.scheme.errorNorm(stepped.stages, h, scale);
  return Number.isNaN(norm) ? Infinity : norm;
}

/** The size factor the controller applies: error_norm^(−1/(order + 1)) with scipy's safety and bounds. */
function sizeFactor(problem: Problem, errorNorm: number, rejected: boolean): number {
  const exponent = -1 / (problem.scheme.errorOrder + 1);
  if (errorNorm >= 1) return Math.max(MIN_FACTOR, SAFETY * errorNorm ** exponent);
  const factor = errorNorm === 0 ? MAX_FACTOR : Math.min(MAX_FACTOR, SAFETY * errorNorm ** exponent);
  return rejected ? Math.min(1, factor) : factor;
}

/** One accepted step from `state`, shrinking a rejected one as scipy's _step_impl does; #NUM! when the step underflows. */
function acceptedStep(problem: Problem, state: SolverState): Read<{ step: AcceptedStep; hAbs: number }> {
  const minStep = MIN_STEP_SPACINGS * Math.abs(nextAfter(state.t, problem.direction) - state.t);
  const attempt = { hAbs: Math.max(state.hAbs, minStep), rejected: false };
  while (attempt.hAbs >= minStep) {
    const tTried = state.t + attempt.hAbs * problem.direction;
    const tNew = problem.direction * (tTried - problem.tf) > 0 ? problem.tf : tTried;
    const h = tNew - state.t;
    const stepped = rungeKuttaStep(problem.scheme, problem.call, state.t, state.y, state.f, h);
    if (isSpreadsheetErrorValue(stepped)) return stepped;
    const errorNorm = errorNormOf(problem, state.y, stepped, h);
    attempt.hAbs = Math.abs(h) * sizeFactor(problem, errorNorm, attempt.rejected);
    if (stepped !== null && errorNorm < 1) return { step: { ...stepped, tOld: state.t, t: tNew, yOld: state.y, h }, hAbs: attempt.hAbs };
    attempt.rejected = true;
  }
  return NUM_ERROR;
}

/** Whether the times lie within the span and run strictly from t0 towards tf. */
export function timesFit(times: readonly number[], t0: number, tf: number): boolean {
  const [low, high] = [Math.min(t0, tf), Math.max(t0, tf)];
  const direction = tf >= t0 ? 1 : -1;
  return times.every((time, index) => time >= low && time <= high && (index === 0 || direction * (time - (times[index - 1] ?? time)) > 0));
}

/** The rows a step answers: the requested times it reaches, by its dense output, or else its own end. */
function rowsOf(problem: Problem, step: AcceptedStep, times: readonly number[] | undefined): Read<OdeRow[]> {
  if (!times) return [{ t: step.t, y: step.y }];
  const reached = times.filter((time) => problem.direction * (time - step.t) <= 0);
  if (reached.length === 0) return [];
  const interpolant = problem.scheme.dense(step, problem.call);
  if (interpolant === null) return NUM_ERROR;
  return isSpreadsheetErrorValue(interpolant) ? interpolant : reached.map((t) => ({ t, y: interpolant(t) }));
}

/** The solution of dy/dt = f(t, y), y(t0) = y0, from t0 to tf (backwards when tf < t0): a row at each requested
 *  time, or at each step; #NUM! for times outside the span or out of order, a step that underflows or a budget spent. */
export function solveOde(f: Derivatives, t0: number, tf: number, y0: readonly number[], options: OdeOptions, meter: WorkMeter = unmetered): Read<OdeRow[]> {
  if (options.times && !timesFit(options.times, t0, tf)) return NUM_ERROR;
  if (t0 === tf) return (options.times ?? [t0]).map((t) => ({ t, y: [...y0] }));
  const problem: Problem = {
    scheme: SCHEMES[options.method],
    call: budgeted(f, meter),
    tf,
    direction: Math.sign(tf - t0),
    rtol: Math.max(options.rtol, MIN_RTOL),
    atol: options.atol,
  };
  const f0 = problem.call(t0, y0);
  if (f0 === null) return NUM_ERROR;
  if (isSpreadsheetErrorValue(f0)) return f0;
  const hAbs = initialStep(problem, t0, y0, f0);
  if (isSpreadsheetErrorValue(hAbs)) return hAbs;
  return rowsToEnd(problem, { t: t0, y: [...y0], f: f0, hAbs }, options.times, options.times ? [] : [{ t: t0, y: [...y0] }]);
}

/** Steps from `state` to tf, gathering the rows. */
function rowsToEnd(problem: Problem, start: SolverState, times: readonly number[] | undefined, rows: OdeRow[]): Read<OdeRow[]> {
  const run = { state: start, times };
  while (problem.direction * (run.state.t - problem.tf) < 0) {
    const accepted = acceptedStep(problem, run.state);
    if (isSpreadsheetErrorValue(accepted)) return accepted;
    const found = rowsOf(problem, accepted.step, run.times);
    if (isSpreadsheetErrorValue(found)) return found;
    rows.push(...found);
    run.times = run.times?.slice(found.length);
    run.state = { t: accepted.step.t, y: accepted.step.y, f: accepted.step.f, hAbs: accepted.hAbs };
  }
  return rows;
}
