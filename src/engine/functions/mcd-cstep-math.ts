/**
 * scikit-learn 1.10's concentration steps for the minimum covariance determinant (`_c_step` and
 * `select_candidates` in sklearn/covariance/_robust_covariance.py): from a start, keep the h rows nearest
 * the current location in the current covariance's Mahalanobis distance, refit, and repeat while the log
 * determinant falls. Ties at the h-th distance keep the row met first in the rows a step looks at. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { isSingularSupport, pseudoInverse } from "./mcd-precision-math";
import { logDeterminant } from "./mixedlm-likelihood-math";
import { permutation } from "./sample-math";

// numpy's allclose, with which a step's log determinant counts as unchanged.
const ALLCLOSE_RELATIVE = 1e-5;
const ALLCLOSE_ABSOLUTE = 1e-8;

/** A location and covariance a concentration step starts from or ends at. */
export interface Scatter {
  location: number[];
  covariance: Matrix;
}

/** One concentration run's answer: its h rows (0-based, ascending), log determinant, and each row's squared distance. */
export interface Estimate extends Scatter {
  logDet: number;
  support: number[];
  distances: number[];
}

/** h row indices to start from, or a location and covariance. */
export type Start = number[] | Scatter;

/** The column means of `rows`. */
export const meanOf = (rows: readonly (readonly number[])[]): number[] =>
  (rows[0] ?? []).map((_, column) => rows.reduce((sum, row) => sum + (row[column] ?? 0), 0) / rows.length);

/** The covariance about `location` divided by the row count, as numpy's `cov(bias=True)`. */
export function biasedCovariance(rows: readonly (readonly number[])[], location: readonly number[]): Matrix {
  const deviations = rows.map((row) => row.map((value, column) => value - (location[column] ?? 0)));
  return location.map((_, i) => location.map((_unused, j) => deviations.reduce((sum, row) => sum + (row[i] ?? 0) * (row[j] ?? 0), 0) / rows.length));
}

/** Each row's squared Mahalanobis distance from `location` under `precision`, summed as (x − μ)P · (x − μ). */
export function squaredDistances(rows: readonly (readonly number[])[], location: readonly number[], precision: Matrix): number[] {
  return rows.map((row) => {
    const centred = row.map((value, column) => value - (location[column] ?? 0));
    const weighted = centred.map((_, k) => centred.reduce((sum, value, j) => sum + value * (precision[j]?.[k] ?? 0), 0));
    return dot(weighted, centred);
  });
}

/** The indices of the `count` smallest distances, ascending by index; a tie keeps the earlier index. */
export function nearest(distances: readonly number[], count: number): number[] {
  const order = distances.map((_, index) => index).sort((a, b) => (distances[a] ?? 0) - (distances[b] ?? 0) || a - b);
  return order.slice(0, count).sort((a, b) => a - b);
}

/** The location, covariance and log determinant of the rows at `support`; #NUM! when the covariance is singular. */
function fitted(rows: Matrix, support: number[]): Read<Omit<Estimate, "distances">> {
  const chosen = support.map((index) => rows[index] ?? []);
  const location = meanOf(chosen);
  const covariance = biasedCovariance(chosen, location);
  if (isSingularSupport(chosen, covariance)) return NUM_ERROR;
  const logDet = logDeterminant(covariance);
  return logDet === null || !Number.isFinite(logDet) ? NUM_ERROR : { location, covariance, logDet, support };
}

type Read<T> = T | SpreadsheetError;

/** The h rows a start picks: the given ones, or those nearest its location. */
function startSupport(rows: Matrix, size: number, start: Start): Read<number[]> {
  if (Array.isArray(start)) return start;
  const precision = pseudoInverse(start.covariance);
  return isSpreadsheetErrorValue(precision) ? precision : nearest(squaredDistances(rows, start.location, precision), size);
}

/** Whether two ascending supports hold the same rows. */
const sameSupport = (left: readonly number[], right: readonly number[]): boolean =>
  left.length === right.length && left.every((index, at) => index === right[at]);

const allClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= ALLCLOSE_ABSOLUTE + ALLCLOSE_RELATIVE * Math.abs(reference);

interface Stepping {
  current: Omit<Estimate, "distances">;
  previous: Omit<Estimate, "distances">;
  previousDistances: number[];
  precision: Matrix;
  remaining: number;
}

/** One step: the h rows nearest `current` in its covariance, refitted. */
function stepped(rows: Matrix, size: number, state: Stepping): Read<Stepping> {
  const precision = pseudoInverse(state.current.covariance);
  if (isSpreadsheetErrorValue(precision)) return precision;
  const distances = squaredDistances(rows, state.current.location, precision);
  const next = fitted(rows, nearest(distances, size));
  if (isSpreadsheetErrorValue(next)) return next;
  return { current: next, previous: state.current, previousDistances: distances, precision, remaining: state.remaining - 1 };
}

/** Steps while the log determinant falls and steps remain, as `_c_step`'s loop. */
function concentrated(rows: Matrix, size: number, first: Omit<Estimate, "distances">, iterations: number): Read<Stepping> {
  const opening = stepped(rows, size, { current: first, previous: first, previousDistances: [], precision: [], remaining: iterations });
  if (isSpreadsheetErrorValue(opening)) return opening;
  const state = { value: opening };
  while (state.value.current.logDet < state.value.previous.logDet && state.value.remaining > 0) {
    const next = stepped(rows, size, state.value);
    if (isSpreadsheetErrorValue(next)) return next;
    state.value = next;
  }
  return state.value;
}

/** `_c_step`'s answer: the last fit with distances from its location in the step before's precision, or that step
 *  before when the determinant rose, unless the steps ran out. */
function settledEstimate(rows: Matrix, { current, previous, previousDistances, precision, remaining }: Stepping): Estimate {
  const unchanged = allClose(current.logDet, previous.logDet) || sameSupport(current.support, previous.support);
  if (remaining > 0 && !unchanged && current.logDet > previous.logDet) return { ...previous, distances: previousDistances };
  return { ...current, distances: squaredDistances(rows, current.location, precision) };
}

/** One concentration run from `start` with at most `iterations` steps; #NUM! when a covariance on the way is singular. */
export function concentrationRun(rows: Matrix, size: number, start: Start, iterations: number): Read<Estimate> {
  const support = startSupport(rows, size, start);
  if (isSpreadsheetErrorValue(support)) return support;
  const first = fitted(rows, support);
  if (isSpreadsheetErrorValue(first)) return first;
  const state = concentrated(rows, size, first, iterations);
  return isSpreadsheetErrorValue(state) ? state : settledEstimate(rows, state);
}

/** `count` random starts, each the first h of a fresh permutation of the rows drawn from the one stream. */
export const randomStarts = (rowCount: number, size: number, count: number, nextWord: () => number): number[][] =>
  Array.from({ length: count }, () => permutation(rowCount, nextWord).slice(0, size));

/** `select_candidates`: a run from each start, the `keep` with the smallest log determinants, smallest first. */
export function bestRuns(rows: Matrix, size: number, starts: readonly Start[], keep: number, iterations: number): Read<Estimate[]> {
  const runs: Estimate[] = [];
  const failed = starts.find((start) => {
    const run = concentrationRun(rows, size, start, iterations);
    if (isSpreadsheetErrorValue(run)) return true;
    runs.push(run);
    return false;
  });
  if (failed !== undefined) return NUM_ERROR;
  return runs
    .map((run, at) => ({ run, at }))
    .sort((a, b) => a.run.logDet - b.run.logDet || a.at - b.at)
    .slice(0, keep)
    .map(({ run }) => run);
}
