/**
 * MINIMIZE's and MINIMIZE.SCALAR's rules: which search runs, the bounds it is given, the budget of
 * evaluations, and what an objective that fails means (its error at the first point is the answer; later, it
 * counts as +∞, as scipy counts NaN as worse). MAXIMIZE minimises −f and answers f. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { boundedMinimum, brentMinimum, type ScalarMinimum } from "./brent-minimize-math";
import { nelderMead, type Box, type NelderMeadResult } from "./nelder-mead-math";
import { quasiNewton } from "./bounded-quasi-newton-math";
import type { Read } from "./table-args";

export const MINIMIZE_METHODS = ["nelder-mead", "bfgs", "l-bfgs-b"] as const;
export type MinimizeMethod = (typeof MINIMIZE_METHODS)[number];
/** 1 to minimise, −1 to maximise. */
export type Sense = 1 | -1;

export type ScalarSample = (x: number) => Read<number>;
type VectorSample = (x: number[]) => Read<number>;

// Evaluations allowed per coordinate, and in all: a costly LAMBDA must not hang a recalculation.
const EVALUATIONS_PER_COORDINATE = 2000;
const MAX_EVALUATIONS = 40000;
// The simplex counts as closed in once its values agree to this share of max(1, |f|), a few roundings, and its points
// to this share of max(1, |x|), scipy's xatol made relative. The values decide: x cannot be resolved more finely
// than f's rounding allows, so a point test that tight would never be met on a flat bottom.
const SIMPLEX_VALUE_TOLERANCE = 1e-14;
const SIMPLEX_POINT_TOLERANCE = 1e-4;
// A minimum this far down is the objective running out of numbers (it overflows into an error, which counts as
// +∞), not a minimum: f is unbounded below.
const UNBOUNDED_VALUE = 1e300;

export interface VectorMinimum {
  x: number[];
  value: number;
  evaluations: number;
}

/** The objective a search sees: sense·f, +∞ for an error or once the first point has failed; and that failure. */
function watched<T>(f: (x: T) => Read<number>, sense: Sense, meter: WorkMeter): { objective: (x: T) => number; failure: () => SpreadsheetError | undefined } {
  const record: { calls: number; failure?: SpreadsheetError } = { calls: 0 };
  const objective = (x: T): number => {
    if (record.failure) return Number.POSITIVE_INFINITY;
    meter(1);
    const value = f(x);
    record.calls += 1;
    if (isSpreadsheetErrorValue(value)) {
      if (record.calls === 1) record.failure = value;
      return Number.POSITIVE_INFINITY;
    }
    return Number.isFinite(value) ? sense * value : Number.POSITIVE_INFINITY;
  };
  return { objective, failure: () => record.failure };
}

/** The bounds checked: lower above upper is #NUM!; bounds that bound nothing (every one infinite) are none. */
export function checkedBox(lower: number[], upper: number[]): Read<Box | undefined> {
  if (lower.some((value, index) => value > (upper[index] ?? Infinity))) return NUM_ERROR;
  return [...lower, ...upper].every((value) => !Number.isFinite(value)) ? undefined : { lower, upper };
}

/** The method asked for, or the default: Nelder-Mead without bounds, L-BFGS-B with them; BFGS cannot honour bounds (#VALUE!). */
export function chosenMethod(method: MinimizeMethod | undefined, bounds: Box | undefined): Read<MinimizeMethod> {
  const chosen = method ?? (bounds ? "l-bfgs-b" : "nelder-mead");
  return chosen === "bfgs" && bounds ? VALUE_ERROR : chosen;
}

export const evaluationBudget = (coordinates: number): number => Math.min(EVALUATIONS_PER_COORDINATE * coordinates, MAX_EVALUATIONS);

/** Nelder-Mead restarted from each answer until a restart finds nothing lower: a simplex can collapse short of the
 *  minimum (its known stall, which scipy's search shows too), and a fresh one from the best point either confirms it or moves on. */
export function restartedSimplex(objective: (x: number[]) => number, start: number[], bounds: Box | undefined): NelderMeadResult {
  const budget = evaluationBudget(start.length);
  const limits = { valueTolerance: SIMPLEX_VALUE_TOLERANCE, pointTolerance: SIMPLEX_POINT_TOLERANCE, bounds };
  const state = { result: nelderMead(objective, start, { ...limits, evaluations: budget }) };
  for (;;) {
    const { result } = state;
    if (!result.converged || result.evaluations >= budget) return result;
    const again = nelderMead(objective, result.x, { ...limits, evaluations: budget - result.evaluations });
    const evaluations = result.evaluations + again.evaluations;
    if (!(again.value < result.value)) return { ...result, evaluations };
    state.result = { ...again, evaluations };
  }
}

function search(method: MinimizeMethod, objective: (x: number[]) => number, start: number[], bounds: Box | undefined) {
  if (method === "nelder-mead") return restartedSimplex(objective, start, bounds);
  return quasiNewton(objective, start, { evaluations: evaluationBudget(start.length), bounds });
}

export interface VectorProblem {
  f: VectorSample;
  start: number[];
  bounds?: Box;
  method: MinimizeMethod;
  sense: Sense;
}

/** The minimum (or maximum) of f from start: the start's error, or #NUM! when the search does not converge to a finite point. */
export function minimizeVector(problem: VectorProblem, meter: WorkMeter = unmetered): Read<VectorMinimum> {
  const { objective, failure } = watched(problem.f, problem.sense, meter);
  const result = search(problem.method, objective, problem.start, problem.bounds);
  const failed = failure();
  if (failed) return failed;
  if (!result.converged || !(Math.abs(result.value) < UNBOUNDED_VALUE) || !result.x.every(Number.isFinite)) return NUM_ERROR;
  return { x: result.x, value: problem.sense * result.value, evaluations: result.evaluations };
}

/** The minimum (or maximum) of f: by Brent's method without bounds, the bounded method within them (both finite, else #NUM!). */
export function minimizeScalar(
  f: ScalarSample,
  bounds: readonly [number, number] | undefined,
  tolerance: number,
  sense: Sense,
  meter: WorkMeter = unmetered,
): Read<ScalarMinimum> {
  if (bounds && (!bounds.every(Number.isFinite) || bounds[0] > bounds[1])) return NUM_ERROR;
  const { objective, failure } = watched(f, sense, meter);
  const result = bounds ? boundedMinimum(objective, bounds[0], bounds[1], tolerance) : brentMinimum(objective, tolerance);
  const failed = failure();
  if (failed) return failed;
  if (isSpreadsheetErrorValue(result)) return result;
  return Math.abs(result.value) < UNBOUNDED_VALUE ? { x: result.x, value: sense * result.value } : NUM_ERROR;
}
