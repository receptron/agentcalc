/**
 * RLM's rules, step for step as statsmodels' `RLM(y, X, M=norm).fit()` with its defaults: least
 * squares first, the scale the MAD of the residuals about 0, then weighted least squares with the
 * norm's weights at r / scale, the scale refitted each step, until the deviance Σρ(r / s) (s the
 * weighted fit's own residual scale) moves by at most 1e-8, at most 50 fits. The standard errors are
 * Huber's H1 covariance: k²·(Σψ²·scale² / (n − p)) / (Σψ′ / n)²·(XᵀX)⁻¹, k = 1 + p/n·var(ψ′) / mean(ψ′)².
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { normalInverse, residualsAt, weightedCoefficients, type DesignData } from "./irls-math";
import { NORMAL_MAD_SCALE } from "./robust-statistics-math";
import type { RobustNorm } from "./rlm-norms";
import { computeMedian } from "./statistical-math";
import { testedRow, testedTable } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

const MAX_FITS = 50;
const DEVIANCE_TOLERANCE = 1e-8;
const Z_REFERENCE = { df: null };

/** One weighted least-squares fit: its coefficients, residuals and own residual scale Σw r² / (n − p). */
interface WeightedStep {
  beta: number[];
  residuals: number[];
  ownScale: number;
}

/** Where the iteration stands: the last fit, the scale from it, the deviance before and after, and the fits made. */
interface IrlsState {
  step: WeightedStep;
  scale: number;
  deviance: number;
  previous: number;
  fits: number;
}

/** A settled RLM: coefficients, their standard errors, the scale and the fits it took. */
export interface RobustFit {
  coefficients: number[];
  errors: number[];
  scale: number;
  fits: number;
  observations: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

function weightedStep(data: DesignData, weights: readonly number[]): Read<WeightedStep> {
  const beta = weightedCoefficients(data, weights);
  if (isSpreadsheetErrorValue(beta)) return beta;
  const residuals = residualsAt(data, beta);
  const ownScale = sum(residuals.map((r, row) => (weights[row] ?? 0) * r * r)) / (data.ys.length - data.design.length);
  return { beta, residuals, ownScale };
}

/** statsmodels' `scale.mad(resid, center=0)`: the median |r| over Φ⁻¹(3/4). */
function madAboutZero(residuals: readonly number[]): number {
  const median = computeMedian(residuals.map(Math.abs));
  return typeof median === "number" ? median / NORMAL_MAD_SCALE : Number.NaN;
}

const devianceOf = (norm: RobustNorm, { residuals, ownScale }: WeightedStep): number => sum(residuals.map((r) => norm.rho(r / ownScale)));

/** The fits after `state` until the deviance settles; #NUM! past MAX_FITS. A scale of 0 (a perfect
 *  fit) stops at once, as statsmodels does. */
function irlsFrom(norm: RobustNorm, data: DesignData, state: IrlsState): Read<IrlsState> {
  // statsmodels' test is "not above the tolerance", so a deviance that is not a number settles too.
  const settled = state.fits > 1 && !(Math.abs(state.deviance - state.previous) > DEVIANCE_TOLERANCE);
  if (state.scale === 0 || settled) return state;
  if (state.fits >= MAX_FITS) return NUM_ERROR;
  const step = weightedStep(
    data,
    state.step.residuals.map((r) => norm.weight(r / state.scale)),
  );
  if (isSpreadsheetErrorValue(step)) return step;
  const next = { step, scale: madAboutZero(step.residuals), deviance: devianceOf(norm, step), previous: state.deviance, fits: state.fits + 1 };
  return irlsFrom(norm, data, next);
}

const populationVariance = (values: readonly number[]): number => {
  const mean = sum(values) / values.length;
  return sum(values.map((value) => (value - mean) ** 2)) / values.length;
};

/** Huber's H1 standard errors at the settled fit. */
function h1Errors(norm: RobustNorm, data: DesignData, { step, scale }: IrlsState, normalInverseDiagonal: number[]): number[] {
  const [n, p] = [data.ys.length, data.design.length];
  const standardized = step.residuals.map((r) => (scale === 0 ? 0 : r / scale));
  const derivatives = standardized.map(norm.psiDerivative);
  const meanDerivative = sum(derivatives) / n;
  const k = 1 + (p / n) * (populationVariance(derivatives) / meanDerivative ** 2);
  const spread = (sum(standardized.map((z) => norm.psi(z) ** 2)) * scale * scale) / (n - p);
  const factor = (k * k * spread) / meanDerivative ** 2;
  return normalInverseDiagonal.map((value) => Math.sqrt(factor * value));
}

/** The RLM fit over the data; #NUM! for a collinear design or one that does not settle. */
export function fitRobust(norm: RobustNorm, data: DesignData): Read<RobustFit> {
  const covariance = normalInverse(data.design);
  const start = weightedStep(
    data,
    data.ys.map(() => 1),
  );
  if (isSpreadsheetErrorValue(covariance) || isSpreadsheetErrorValue(start)) return NUM_ERROR;
  const first = { step: start, scale: madAboutZero(start.residuals), deviance: devianceOf(norm, start), previous: Number.POSITIVE_INFINITY, fits: 1 };
  const final = irlsFrom(norm, data, first);
  if (isSpreadsheetErrorValue(final)) return final;
  const errors = h1Errors(
    norm,
    data,
    final,
    covariance.map((row, j) => row[j] ?? 0),
  );
  return { coefficients: final.step.beta, errors, scale: final.scale, fits: final.fits, observations: data.ys.length };
}

/** RLM's spill: the coefficient table with z, then the scale, the fits, the observations and the degrees of freedom. */
export function robustSummary(fit: RobustFit, yName: CellValue, names: readonly CellValue[]): CellValue[][] {
  const labels = ["const", ...names];
  const rows = labels.map((label, j) => testedRow(label, fit.coefficients[j] ?? 0, fit.errors[j] ?? 0, Z_REFERENCE));
  const [n, p] = [fit.observations, fit.coefficients.length];
  return testedTable(
    yName,
    rows,
    [
      ["Scale", fit.scale],
      ["No. Iterations", fit.fits],
      ["No. Observations", n],
      ["Df Residuals", n - p],
      ["Df Model", p - 1],
    ],
    Z_REFERENCE,
  );
}
