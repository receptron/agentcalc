/**
 * The four covariance types of scikit-learn 1.10.0's GaussianMixture: how each estimates its covariances from the
 * responsibilities, turns them into the Cholesky factors of the precisions, and scores a row's squared distance from
 * each component, following sklearn/mixture/_gaussian_mixture.py term by term. Covariances are held laid out as the
 * answer shows them: full as k blocks of d × d stacked, tied as one d × d, diag as k rows of d, spherical as k × 1.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { cholesky, dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { numpyMean, numpySum } from "./numpy-sum";
import { forwardSubstituted } from "./triangular-solve-math";

export const COVARIANCE_TYPES = ["full", "tied", "diag", "spherical"] as const;
export type CovarianceType = (typeof COVARIANCE_TYPES)[number];

// scikit-learn's reg_covar, added to every variance.
export const REG_COVAR = 1e-6;

/** What one EM step knows: the rows, the responsibilities (rows × k), each component's weight sum and mean. */
export interface Moments {
  x: Matrix;
  resp: Matrix;
  nk: number[];
  means: Matrix;
}

const column = (matrix: Matrix, at: number): number[] => matrix.map((row) => row[at] ?? 0);
const widthOf = (x: Matrix): number => x[0]?.length ?? 0;

/** A symmetric matrix from the entries at and below its diagonal. */
const mirrored = (size: number, entry: (row: number, col: number) => number): Matrix => {
  const lower = Array.from({ length: size }, (_, row) => Array.from({ length: row + 1 }, (_cell, col) => entry(row, col)));
  return lower.map((_, row) => Array.from({ length: size }, (_cell, col) => (col <= row ? lower[row]?.[col] : lower[col]?.[row]) ?? 0));
};

const regularised = (matrix: Matrix): Matrix => matrix.map((row, r) => row.map((value, c) => (r === c ? value + REG_COVAR : value)));

/** full: each component's ((resp · diff)ᵀ diff) / nk, plus reg_covar on the diagonal, stacked. */
function fullCovariances({ x, resp, nk, means }: Moments): Matrix {
  return means.flatMap((mean, k) => {
    const weights = column(resp, k);
    const diffs = x.map((row) => row.map((value, c) => value - (mean[c] ?? 0)));
    const entry = (a: number, b: number): number => diffs.reduce((sum, diff, i) => sum + (weights[i] ?? 0) * (diff[a] ?? 0) * (diff[b] ?? 0), 0) / (nk[k] ?? 1);
    return regularised(mirrored(mean.length, entry));
  });
}

/** tied: (XᵀX − Σ nk · meanᵀ mean) / Σ nk, plus reg_covar on the diagonal. */
function tiedCovariance({ x, nk, means }: Moments): Matrix {
  const total = numpySum(nk);
  const entry = (a: number, b: number): number => {
    const squares = x.reduce((sum, row) => sum + (row[a] ?? 0) * (row[b] ?? 0), 0);
    const meanSquares = means.reduce((sum, mean, k) => sum + (nk[k] ?? 0) * (mean[a] ?? 0) * (mean[b] ?? 0), 0);
    return (squares - meanSquares) / total;
  };
  return regularised(mirrored(widthOf(x), entry));
}

/** diag: each component's weighted mean of squares less its squared mean, plus reg_covar. */
function diagCovariances({ x, resp, nk, means }: Moments): Matrix {
  return means.map((mean, k) =>
    mean.map(
      (centre, c) => x.reduce((sum, row, i) => sum + (resp[i]?.[k] ?? 0) * ((row[c] ?? 0) * (row[c] ?? 0)), 0) / (nk[k] ?? 1) - centre * centre + REG_COVAR,
    ),
  );
}

/** spherical: the mean of each component's diag variances. */
const sphericalVariances = (moments: Moments): Matrix => diagCovariances(moments).map((variances) => [numpyMean(variances)]);

/** The covariances of a type, laid out as the answer shows them. */
export function estimateCovariances(type: CovarianceType, moments: Moments): Matrix {
  if (type === "full") return fullCovariances(moments);
  if (type === "tied") return tiedCovariance(moments);
  return type === "diag" ? diagCovariances(moments) : sphericalVariances(moments);
}

/** (L⁻¹)ᵀ for L the lower Cholesky factor of a covariance: upper triangular, as solve_triangular(L, I).T gives it;
 *  undefined when the covariance is not positive definite. */
function precisionFactor(covariance: Matrix): Matrix | undefined {
  const lower = cholesky(covariance);
  if (isSpreadsheetErrorValue(lower)) return undefined;
  return lower.map((_, a) =>
    forwardSubstituted(
      lower,
      lower.map((__, j) => (j === a ? 1 : 0)),
    ),
  );
}

/** The Cholesky factors of the precisions, laid out as the covariances; undefined where scikit-learn raises
 *  "ill-defined empirical covariance". */
export function precisionCholesky(type: CovarianceType, covariances: Matrix, width: number): Matrix | undefined {
  if (type === "diag" || type === "spherical") {
    if (covariances.some((row) => row.some((value) => !(value > 0)))) return undefined;
    return covariances.map((row) => row.map((value) => 1 / Math.sqrt(value)));
  }
  const blocks = type === "tied" ? [covariances] : Array.from({ length: covariances.length / width }, (_, k) => covariances.slice(k * width, (k + 1) * width));
  const factors = blocks.map(precisionFactor);
  return factors.every((factor) => factor !== undefined) ? factors.flat() : undefined;
}

const diagonalLogSum = (block: Matrix): number => block.reduce((sum, row, r) => sum + Math.log(row[r] ?? 0), 0);

/** Each component's log-determinant of its precision factor. */
export function logDeterminants(type: CovarianceType, factors: Matrix, count: number, width: number): number[] {
  if (type === "tied") return Array.from({ length: count }, () => diagonalLogSum(factors));
  if (type === "diag") return factors.map((row) => row.reduce((sum, value) => sum + Math.log(value), 0));
  if (type === "spherical") return factors.map((row) => width * Math.log(row[0] ?? 0));
  return Array.from({ length: count }, (_, k) => diagonalLogSum(factors.slice(k * width, (k + 1) * width)));
}

const times = (row: readonly number[], matrix: Matrix): number[] => (matrix[0] ?? []).map((_, c) => dot(row, column(matrix, c)));
const squaredNorm = (row: readonly number[]): number => dot(row, row);

/** full: ‖x·P − mean·P‖² for each component's factor P. */
function fullDistances(x: Matrix, means: Matrix, factors: Matrix): Matrix {
  const width = widthOf(x);
  const projected = means.map((mean, k) => {
    const factor = factors.slice(k * width, (k + 1) * width);
    return { factor, centre: times(mean, factor) };
  });
  return x.map((row) => projected.map(({ factor, centre }) => squaredNorm(times(row, factor).map((value, c) => value - (centre[c] ?? 0)))));
}

/** tied: ‖mean·P‖² − 2 (x·P)·(mean·P) + ‖x·P‖², projecting once. */
function tiedDistances(x: Matrix, means: Matrix, factor: Matrix): Matrix {
  const centres = means.map((mean) => times(mean, factor));
  return x.map((row) => {
    const point = times(row, factor);
    return centres.map((centre) => squaredNorm(centre) - 2 * dot(point, centre) + squaredNorm(point));
  });
}

/** diag: Σ mean²·prec − 2 x·(mean·prec) + x²·prec, prec the factor squared; the first sum is numpy's row sum. */
function diagDistances(x: Matrix, means: Matrix, factors: Matrix): Matrix {
  const precisions = factors.map((row) => row.map((value) => value * value));
  const meanTerms = means.map((mean, k) => numpySum(mean.map((value, c) => value * value * (precisions[k]?.[c] ?? 0))));
  const scaled = means.map((mean, k) => mean.map((value, c) => value * (precisions[k]?.[c] ?? 0)));
  return x.map((row) => {
    const squares = row.map((value) => value * value);
    return means.map((_, k) => (meanTerms[k] ?? 0) - 2 * dot(row, scaled[k] ?? []) + dot(squares, precisions[k] ?? []));
  });
}

/** spherical: ‖mean‖²·prec − 2 (x·mean)·prec + ‖x‖²·prec; ‖mean‖² is numpy's row sum. */
function sphericalDistances(x: Matrix, means: Matrix, factors: Matrix): Matrix {
  const precisions = factors.map((row) => (row[0] ?? 0) * (row[0] ?? 0));
  const meanNorms = means.map((mean) => numpySum(mean.map((value) => value * value)));
  return x.map((row) => {
    const norm = squaredNorm(row);
    return means.map((mean, k) => (meanNorms[k] ?? 0) * (precisions[k] ?? 0) - 2 * (dot(row, mean) * (precisions[k] ?? 0)) + norm * (precisions[k] ?? 0));
  });
}

/** Each row's squared Mahalanobis distance from each component (rows × k). */
export function squaredDistances(type: CovarianceType, x: Matrix, means: Matrix, factors: Matrix): Matrix {
  if (type === "full") return fullDistances(x, means, factors);
  if (type === "tied") return tiedDistances(x, means, factors);
  return type === "diag" ? diagDistances(x, means, factors) : sphericalDistances(x, means, factors);
}
