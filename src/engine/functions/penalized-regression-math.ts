/**
 * RIDGE, LASSO and ELASTICNET: least squares with the coefficients penalised, the intercept not, as
 * scikit-learn's Ridge, Lasso and ElasticNet fit them. x and y are centred (and x divided by each column's
 * population standard deviation when standardizing, as StandardScaler does); the coefficients are fitted
 * there and given back at the data's own scale, the intercept then putting the fit through the means.
 * Ridge is closed form; the elastic net is cyclic coordinate descent run until its duality gap, the bound on
 * how far the objective is from its least, is a negligible share of y's spread, as scikit-learn's cd_fast stops.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitRegression, type RegressionData } from "./linest-math";
import { decompose, solve } from "./matrix-math";
import { dot } from "./projection";
import { sampleMean } from "./sampleMean";

// The duality gap, as a share of the centred y's sum of squares, at which the descent has settled.
const GAP_TOLERANCE = 1e-12;
// A descent that has not settled after this many sweeps, or this many cell updates in all, is #NUM!. A wide
// lasso with a small alpha can need tens of thousands of sweeps; the work bound keeps a large table's bounded.
const MAX_SWEEPS = 1_000_000;
const MAX_CELL_UPDATES = 1_000_000_000;

/** x and y centred on their means, x divided by its scales; the columns as columns. */
export interface Centred {
  columns: number[][];
  ys: number[];
  xMeans: number[];
  yMean: number;
  scales: number[];
}

export interface PenaltyFit {
  intercept: number;
  coefficients: number[];
}

/** A column's population standard deviation about `mean`, or 1 for a column that never varies. */
function scaleOf(column: readonly number[], mean: number): number {
  const sd = Math.sqrt(column.reduce((sum, value) => sum + (value - mean) ** 2, 0) / column.length);
  return sd === 0 ? 1 : sd;
}

/** The data centred, and scaled when `standardize`. */
export function centred({ ys, columns }: RegressionData, standardize: boolean): Centred {
  const xMeans = columns.map((column) => sampleMean(column));
  const scales = columns.map((column, index) => (standardize ? scaleOf(column, xMeans[index] ?? 0) : 1));
  const yMean = sampleMean(ys);
  return {
    columns: columns.map((column, index) => column.map((value) => (value - (xMeans[index] ?? 0)) / (scales[index] ?? 1))),
    ys: ys.map((y) => y - yMean),
    xMeans,
    yMean,
    scales,
  };
}

/** The coefficients fitted on the centred columns, given back at the data's scale with their intercept. */
export function atDataScale(weights: readonly number[], { xMeans, yMean, scales }: Centred): PenaltyFit {
  const coefficients = weights.map((weight, index) => weight / (scales[index] ?? 1));
  return { coefficients, intercept: yMean - dot(xMeans, coefficients) };
}

/** Ridge on the centred data: (ZᵀZ + penalty·I)⁻¹Zᵀy, the penalty on ‖y − Zw‖² + penalty·‖w‖². */
export function ridgeWeights({ columns, ys }: Centred, penalty: number): number[] | SpreadsheetError {
  const gram = columns.map((left, i) => columns.map((right, j) => dot(left, right) + (i === j ? penalty : 0)));
  const decomposition = decompose(gram);
  return decomposition
    ? solve(
        decomposition,
        columns.map((column) => dot(column, ys)),
      )
    : NUM_ERROR;
}

/** The least-squares fit with a constant, a collinear x left out at 0, as OLS and LINEST fit it. */
export function leastSquares(data: RegressionData): PenaltyFit {
  const fit = fitRegression(data, true);
  return { intercept: fit.intercept, coefficients: fit.coefficients };
}

/** The penalties of ½‖y − Zw‖² + l1·‖w‖₁ + ½·l2·‖w‖², scikit-learn's cd_fast form. */
export interface Penalties {
  l1: number;
  l2: number;
}

interface Descent {
  weights: number[];
  residual: number[];
}

const softThreshold = (value: number, threshold: number): number => Math.sign(value) * Math.max(Math.abs(value) - threshold, 0);

/** One cyclic sweep, each coefficient set to its least given the others, the residual kept in step. */
function sweep({ columns }: Centred, squaredNorms: readonly number[], { l1, l2 }: Penalties, state: Descent): void {
  columns.forEach((column, j) => {
    const norm = squaredNorms[j] ?? 0;
    if (norm === 0) return;
    const old = state.weights[j] ?? 0;
    const next = softThreshold(dot(column, state.residual) + norm * old, l1) / (norm + l2);
    if (next === old) return;
    column.forEach((value, row) => (state.residual[row] = (state.residual[row] ?? 0) - value * (next - old)));
    state.weights[j] = next;
  });
}

/** scikit-learn's duality gap for the elastic net at the current weights. */
function dualityGap({ columns, ys }: Centred, { l1, l2 }: Penalties, { weights, residual }: Descent): number {
  const correlations = columns.map((column, j) => dot(column, residual) - l2 * (weights[j] ?? 0));
  const dualNorm = correlations.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const residualSquares = dot(residual, residual);
  const shrink = dualNorm > l1 ? l1 / dualNorm : 1;
  const base = dualNorm > l1 ? 0.5 * residualSquares * (1 + shrink * shrink) : residualSquares;
  const l1Norm = weights.reduce((sum, weight) => sum + Math.abs(weight), 0);
  return base + l1 * l1Norm - shrink * dot(residual, ys) + 0.5 * l2 * (1 + shrink * shrink) * dot(weights, weights);
}

/** The elastic net's weights on the centred data from `start`, or #NUM! when the descent does not settle. */
export function descend(data: Centred, penalties: Penalties, start: readonly number[]): number[] | SpreadsheetError {
  const squaredNorms = data.columns.map((column) => dot(column, column));
  const fitted = data.ys.map((_, row) => data.columns.reduce((sum, column, j) => sum + (column[row] ?? 0) * (start[j] ?? 0), 0));
  const state: Descent = { weights: [...start], residual: data.ys.map((y, row) => y - (fitted[row] ?? 0)) };
  const bound = GAP_TOLERANCE * dot(data.ys, data.ys);
  const sweeps = Math.min(MAX_SWEEPS, Math.ceil(MAX_CELL_UPDATES / Math.max(1, data.ys.length * data.columns.length)));
  const progress = { sweeps: 0, settled: false };
  while (!progress.settled && progress.sweeps < sweeps) {
    sweep(data, squaredNorms, penalties, state);
    progress.settled = dualityGap(data, penalties, state) <= bound;
    progress.sweeps += 1;
  }
  return progress.settled ? state.weights : NUM_ERROR;
}
