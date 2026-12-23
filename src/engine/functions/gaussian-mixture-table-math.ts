/**
 * GAUSSIAN.MIXTURE's answer over a table already read listwise (completeRows.ts): the work limit checked before
 * fitting, the fit of gaussian-mixture-math.ts, and the part laid out on the sheet, a row left out answering blank.
 */

import { isTooLargeToLayOut, alignedRows, type CompleteRows } from "./completeRows";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import type { CovarianceType } from "./gaussian-mixture-covariance-math";
import { EM_ITERATIONS, fitMixture, logSumExp, type MixtureFit } from "./gaussian-mixture-math";
import { MAX_ITERATIONS } from "./kmeans-math";
import type { Matrix } from "./matrix-math";
import { numpyMean } from "./numpy-sum";

export const MIXTURE_PARTS = ["labels", "proba", "means", "covariances", "weights", "bic", "aic", "score", "converged", "n_iter"] as const;
export type MixturePart = (typeof MIXTURE_PARTS)[number];

// The most work a fit may plan for, in weighted units, counted for its worst case (every iteration run) before it starts.
export const MAX_MIXTURE_WORK = 2 ** 28;
// k-means++ tries 2 + ⌊ln k⌋ candidates per centre, and Lloyd relabels once more after its last iteration.
const [KMEANS_TRIALS_BASE, LLOYD_RELABEL, FINAL_E_STEP] = [2, 1, 1];

export interface MixtureRequest {
  data: CompleteRows;
  count: number;
  type: CovarianceType;
  part: MixturePart;
  nextWord: () => number;
  /** max_iter, scikit-learn's default unless a test caps it. */
  iterations?: number;
}

/** One EM iteration's weighted units for a covariance type: the distances, the estimates and the factorisations. */
function emIterationWork(type: CovarianceType, rows: number, count: number, width: number): number {
  if (type === "full") return rows * count * width * width + count * width ** 3;
  if (type === "tied") return rows * count * width + (rows + count) * width * width + width ** 3;
  return rows * count * width;
}

/** The worst-case work of a fit: k-means++ and every Lloyd iteration, then every EM iteration and the last E-step. */
export function mixtureWork(type: CovarianceType, rows: number, count: number, width: number): number {
  const kMeans = rows * count * width * (MAX_ITERATIONS + LLOYD_RELABEL + KMEANS_TRIALS_BASE + Math.floor(Math.log(count)));
  return kMeans + (EM_ITERATIONS + FINAL_E_STEP) * emIterationWork(type, rows, count, width);
}

/** The first component of largest weighted log-probability, as numpy's argmax picks it. */
export const firstLargest = (row: readonly number[]): number => row.reduce((best, value, k) => (value > (row[best] ?? -Infinity) ? k : best), 0);

/** The free parameters scikit-learn's _n_parameters counts for BIC and AIC. */
function parameterCount(type: CovarianceType, count: number, width: number): number {
  const triangle = (width * (width + 1)) / 2;
  const covariance = { full: count * triangle, tied: triangle, diag: count * width, spherical: count }[type];
  return covariance + width * count + count - 1;
}

/** The mean log-likelihood per row: score. */
const meanScore = (fit: MixtureFit): number => numpyMean(fit.weighted.map(logSumExp));

/** A single-number part, #NUM! where it is not finite. */
function scalarPart(fit: MixtureFit, part: "bic" | "aic" | "score", type: CovarianceType, data: CompleteRows): number | SpreadsheetError {
  const rows = data.rows.length;
  const score = meanScore(fit);
  const parameters = parameterCount(type, fit.means.length, data.width);
  const value = { score, bic: -2 * score * rows + parameters * Math.log(rows), aic: -2 * score * rows + 2 * parameters }[part];
  return Number.isFinite(value) ? value : NUM_ERROR;
}

/** A per-row part laid on the table's rows: each row's label, or its probability under each component. */
function rowPart(fit: MixtureFit, part: "labels" | "proba", data: CompleteRows): CellArray | SpreadsheetError {
  if (part === "labels")
    return alignedRows(
      fit.weighted.map((row) => [firstLargest(row)]),
      data,
      1,
    );
  const proba = fit.weighted.map((row) => {
    const norm = logSumExp(row);
    return row.map((value) => Math.exp(value - norm));
  });
  return alignedRows(proba, data, fit.means.length);
}

const allFinite = (matrix: Matrix): boolean => matrix.every((row) => row.every(Number.isFinite));

/** Each row has a finite largest weighted log-probability and no NaN or +∞; a remote component's −∞ is its zero share. */
const usableRows = (weighted: Matrix): boolean =>
  weighted.every((row) => Number.isFinite(row[firstLargest(row)]) && row.every((value) => value === -Infinity || Number.isFinite(value)));

/** The fitted parameters laid out: means k × d, covariances as gaussian-mixture-covariance-math.ts holds them, weights k × 1. */
function parameterPart(fit: MixtureFit, part: "means" | "covariances" | "weights"): Matrix | SpreadsheetError {
  const matrix = { means: fit.means, covariances: fit.covariances, weights: fit.weights.map((weight) => [weight]) }[part];
  return allFinite(matrix) ? matrix : NUM_ERROR;
}

/** The part asked for from a finished fit. */
function mixturePart(fit: MixtureFit, request: MixtureRequest): CellArray | number | boolean | SpreadsheetError {
  const { part, type, data } = request;
  if (part === "converged") return fit.converged;
  if (part === "n_iter") return fit.iterations;
  if (part === "labels" || part === "proba") return usableRows(fit.weighted) ? rowPart(fit, part, data) : NUM_ERROR;
  if (part === "bic" || part === "aic" || part === "score") return scalarPart(fit, part, type, data);
  return parameterPart(fit, part);
}

/** GAUSSIAN.MIXTURE: #NUM! for fewer than two rows, k outside 1 to the rows, a fit past the work limit, a probability
 *  table too large to lay out, an ill-defined covariance or an answer that is not finite. */
export function mixtureTable(request: MixtureRequest, workLimit = MAX_MIXTURE_WORK): CellArray | number | boolean | SpreadsheetError {
  const { data, count, type, part } = request;
  const rows = data.rows.length;
  if (rows < 2 || count < 1 || count > rows) return NUM_ERROR;
  if (part === "proba" && isTooLargeToLayOut(data.height, count)) return NUM_ERROR;
  if (mixtureWork(type, rows, count, data.width) > workLimit) return NUM_ERROR;
  const fit = fitMixture(data.rows, count, type, request.nextWord, request.iterations);
  return fit ? mixturePart(fit, request) : NUM_ERROR;
}
