/**
 * Systems of ordinary differential equations dy/dt = f(t, y), integrated as scipy 1.18.1's solve_ivp does
 * with RK45 or DOP853: the same first step, error scale, step-size controller and dense output, so the
 * steps are scipy's. Pure: a derivative function in, a row per time out (or the failure).
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { brentRoot } from "./brent-math";
import { nextAfter } from "./double-double-math";
import { DOP853, RK45, rungeKuttaStep, type AcceptedStep, type Call, type Interpolant, type Scheme } from "./runge-kutta-math";
import type { Read } from "./table-args";

/** The derivatives at (t, y), one per component, or the error the function answers there. */
export type Derivatives = (t: number, y: readonly number[]) => Read<number[]>;

export const ODE_METHODS = ["rk45", "dop853"] as const;
export type OdeMethod = (typeof ODE_METHODS)[number];

/** The event function g(t, y), whose zero is the event, or the error it answers there. */
export type EventFunction = (t: number, y: readonly number[]) => Read<number>;

export interface OdeEvent {
  g: EventFunction;
  /** Stop at the first event; otherwise every event over the span is answered instead of the solution. */
  terminal: boolean;
  /** Only rising (> 0) or falling (< 0) zeros count; 0 counts both. */
  direction: number;
}

export interface OdeOptions {
  method: OdeMethod;
  rtol: number;
  atol: number;
  /** Times to answer at, ordered from t0 towards tf; left out, every step the solver takes is answered. */
  times?: readonly number[];
  event?: OdeEvent;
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
// solve_event_equation asks brentq for 4ε, not its default absolute xtol, so an event near t = 0 keeps its digits.
const EVENT_XTOL = 4 * Number.EPSILON;

const SCHEMES: Readonly<Record<OdeMethod, Scheme>> = { rk45: RK45, dop853: DOP853 };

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

/** The step's dense output, built once and only when something asks for it. */
function lazyInterpolant(problem: Problem, step: AcceptedStep): () => Read<Interpolant> {
  const cache: { built?: Read<Interpolant> } = {};
  return () => (cache.built ??= problem.scheme.dense(step, problem.call) ?? NUM_ERROR);
}

/** The rows a step answers up to `end`: the requested times it reaches, by its dense output, or else its own end. */
function rowsOf(problem: Problem, step: AcceptedStep, end: number, times: readonly number[] | undefined, dense: () => Read<Interpolant>): Read<OdeRow[]> {
  if (!times) return [{ t: step.t, y: step.y }];
  const reached = times.filter((time) => problem.direction * (time - end) <= 0);
  if (reached.length === 0) return [];
  const interpolant = dense();
  return isSpreadsheetErrorValue(interpolant) ? interpolant : reached.map((t) => ({ t, y: interpolant(t) }));
}

/** scipy's find_active_events: g reaches or crosses zero over the step, in the counted direction. */
function crosses(g: number, gNew: number, direction: number): boolean {
  const [up, down] = [g <= 0 && gNew >= 0, g >= 0 && gNew <= 0];
  return direction > 0 ? up : direction < 0 ? down : up || down;
}

interface EventCheck {
  g: number;
  crossing: OdeRow | null;
}

/** g at the step's end, and where it crosses zero within the step: brentq on g over the dense output. */
function eventCheck(event: OdeEvent, gOld: number, step: AcceptedStep, dense: () => Read<Interpolant>): Read<EventCheck> {
  const g = event.g(step.t, step.y);
  if (isSpreadsheetErrorValue(g)) return g;
  if (!crosses(gOld, g, event.direction)) return { g, crossing: null };
  const interpolant = dense();
  if (isSpreadsheetErrorValue(interpolant)) return interpolant;
  const root = brentRoot((t) => event.g(t, interpolant(t)), step.tOld, step.t, EVENT_XTOL);
  return isSpreadsheetErrorValue(root) ? root : { g, crossing: { t: root, y: interpolant(root) } };
}

/** The solution of dy/dt = f(t, y), y(t0) = y0, from t0 to tf (backwards when tf < t0): a row at each requested
 *  time, or at each step, ending at a terminal event; or a row per event when the event is not terminal (#N/A
 *  for none). #NUM! for times outside the span or out of order, a step that underflows or a budget spent. */
export function solveOde(f: Derivatives, t0: number, tf: number, y0: readonly number[], options: OdeOptions, meter: WorkMeter = unmetered): Read<OdeRow[]> {
  if (options.times && !timesFit(options.times, t0, tf)) return NUM_ERROR;
  const recordsEvents = options.event?.terminal === false;
  if (t0 === tf) return recordsEvents ? NA_ERROR : (options.times ?? [t0]).map((t) => ({ t, y: [...y0] }));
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
  const g = options.event ? options.event.g(t0, y0) : 0;
  if (isSpreadsheetErrorValue(g)) return g;
  const rows = options.times ? [] : [{ t: t0, y: [...y0] }];
  const run = runToEnd(problem, { state: { t: t0, y: [...y0], f: f0, hAbs }, times: options.times, g, rows, crossings: [] }, options.event);
  if (isSpreadsheetErrorValue(run)) return run;
  if (!recordsEvents) return run.rows;
  return run.crossings.length > 0 ? run.crossings : NA_ERROR;
}

interface Run {
  state: SolverState;
  times: readonly number[] | undefined;
  /** The event function at the state, 0 when there is no event. */
  g: number;
  rows: OdeRow[];
  crossings: OdeRow[];
}

/** Steps from the run's state to tf, or to a terminal event, gathering the rows and the events. */
function runToEnd(problem: Problem, run: Run, event: OdeEvent | undefined): Read<Run> {
  while (problem.direction * (run.state.t - problem.tf) < 0) {
    const accepted = acceptedStep(problem, run.state);
    if (isSpreadsheetErrorValue(accepted)) return accepted;
    const stopped = recordStep(problem, run, accepted.step, event);
    if (isSpreadsheetErrorValue(stopped)) return stopped;
    if (stopped) return run;
    run.state = { t: accepted.step.t, y: accepted.step.y, f: accepted.step.f, hAbs: accepted.hAbs };
  }
  return run;
}

/** Adds one accepted step's rows and event to the run; true when a terminal event ends the integration there. */
function recordStep(problem: Problem, run: Run, step: AcceptedStep, event: OdeEvent | undefined): Read<boolean> {
  const dense = lazyInterpolant(problem, step);
  const check = event ? eventCheck(event, run.g, step, dense) : { g: run.g, crossing: null };
  if (isSpreadsheetErrorValue(check)) return check;
  const stop = event?.terminal && check.crossing ? check.crossing : null;
  const found = rowsOf(problem, step, stop?.t ?? step.t, run.times, dense);
  if (isSpreadsheetErrorValue(found)) return found;
  run.rows.push(...(stop ? endedAt(found, stop, run.times) : found));
  run.times = run.times?.slice(found.length);
  run.g = check.g;
  if (check.crossing) run.crossings.push(check.crossing);
  return stop !== null;
}

/** A terminal step's rows, ending on the event's own row. */
function endedAt(found: OdeRow[], stop: OdeRow, times: readonly number[] | undefined): OdeRow[] {
  if (!times) return [stop];
  return found.at(-1)?.t === stop.t ? found : [...found, stop];
}
