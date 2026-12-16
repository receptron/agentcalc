/**
 * Maximum likelihood by Newton's method for a concave log-likelihood: each step solves the information
 * matrix (minus the Hessian) against the gradient, halved until the likelihood does not fall and the
 * parameters stay feasible. It is done when a step moves no parameter by more than LOGIT's tolerance.
 * Separated data, where the maximum lies at infinity, are #NUM!: Newton does not settle, or settles where
 * the information matrix is singular to within rounding. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { identified, settled } from "./logit-math";
import { inverse, type Matrix } from "./matrix-math";

type Read<T> = T | SpreadsheetError;

const MAX_STEPS = 100;
const MAX_HALVINGS = 40;
// A likelihood this share below the last still counts as not falling: rounding near the maximum.
const ROUNDING = 1e-12;

/** The log-likelihood at a point with its gradient and information matrix; null where it is not finite. */
export interface Curvature {
  value: number;
  gradient: number[];
  information: Matrix;
}

/** A log-likelihood of 0 with no gradient or information, over `size` parameters: the start of a sum. */
export const zeroCurvature = (size: number): Curvature => ({
  value: 0,
  gradient: Array.from({ length: size }, () => 0),
  information: Array.from({ length: size }, () => Array.from({ length: size }, () => 0)),
});

/** The problem: its curvature at a point, and which points are allowed (all, when left out). */
export interface Likelihood {
  at: (theta: readonly number[]) => Curvature | null;
  feasible?: (theta: readonly number[]) => boolean;
  /** When a step (with the inverse information it was solved against, and the step before it) is small enough to
   *  stop; LOGIT's when left out. */
  settled?: (step: readonly number[], theta: readonly number[], covariance: Matrix, previous: SolvedStep | null) => boolean;
  /** Whether the maximum is identified; LOGIT's variance-inflation test when left out. */
  identified?: (information: Matrix, covariance: Matrix, theta: readonly number[]) => boolean;
}

/** The maximum: where it lies, the inverse of the information there, and the log-likelihood. */
export interface Maximum {
  theta: number[];
  covariance: Matrix;
  value: number;
}

/** A Newton step with the inverse information it was solved against. */
export interface SolvedStep {
  step: readonly number[];
  covariance: Matrix;
}

interface Point {
  theta: number[];
  curvature: Curvature;
  done: boolean;
  previous: SolvedStep | null;
}

const allowed = (problem: Likelihood, theta: readonly number[]): boolean => theta.every(Number.isFinite) && (problem.feasible?.(theta) ?? true);

/** The first of the step, its half, its quarter, … that keeps the likelihood from falling; done when
 *  the whole step is within the tolerance. */
function accepted(problem: Likelihood, point: Point, step: readonly number[], covariance: Matrix): Point | null {
  const floor = point.curvature.value - ROUNDING * (1 + Math.abs(point.curvature.value));
  return Array.from({ length: MAX_HALVINGS }).reduce<Point | null>((found, _, halvings) => {
    if (found) return found;
    const theta = point.theta.map((value, j) => value + (step[j] ?? 0) / 2 ** halvings);
    const curvature = allowed(problem, theta) ? problem.at(theta) : null;
    const done = problem.settled ? problem.settled(step, theta, covariance, point.previous) : settled(step, theta);
    return curvature && curvature.value >= floor ? { theta, curvature, done, previous: { step, covariance } } : null;
  }, null);
}

/** One Newton step from the point; #NUM! when the information is singular or no fraction of the step serves. */
function stepFrom(problem: Likelihood, point: Point): Read<Point> {
  const covariance = inverse(point.curvature.information);
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const step = covariance.map((row) => row.reduce((sum, value, j) => sum + value * (point.curvature.gradient[j] ?? 0), 0));
  return accepted(problem, point, step, covariance) ?? NUM_ERROR;
}

function climb(problem: Likelihood, point: Point, remaining: number): Read<Point> {
  if (point.done || remaining === 0) return point;
  const next = stepFrom(problem, point);
  return isSpreadsheetErrorValue(next) ? next : climb(problem, next, remaining - 1);
}

/** The maximum from `start`; #NUM! when Newton fails, does not settle, or settles unidentified. */
export function maximise(problem: Likelihood, start: number[]): Read<Maximum> {
  const curvature = allowed(problem, start) ? problem.at(start) : null;
  if (curvature === null) return NUM_ERROR;
  const final = climb(problem, { theta: start, curvature, done: false, previous: null }, MAX_STEPS);
  if (isSpreadsheetErrorValue(final) || !final.done) return NUM_ERROR;
  const covariance = inverse(final.curvature.information);
  if (isSpreadsheetErrorValue(covariance) || !(problem.identified ?? identified)(final.curvature.information, covariance, final.theta)) return NUM_ERROR;
  return { theta: final.theta, covariance, value: final.curvature.value };
}
