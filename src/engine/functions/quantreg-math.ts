/**
 * QUANTREG's rules, as statsmodels' `QuantReg(y, X).fit(q)` with its defaults, but solved exactly:
 * statsmodels' own iteration (least squares, then each row weighted by 1 / |r|, |r| floored at 1e-6 and
 * times q below the fit and 1 − q above, until no coefficient moves by more than 1e-6, at most 1000
 * fits) only starts the search, which then walks the linear program's vertices to its optimum
 * (quantile-vertex-math.ts); statsmodels stops within its tolerance short of it. The covariance is
 * statsmodels' at that optimum, the robust sandwich (XᵀX)⁻¹XᵀDX(XᵀX)⁻¹, D = (q / f)² above the fit and
 * ((1 − q) / f)² elsewhere, f the Epanechnikov kernel density of the residuals at 0 with the
 * Hall-Sheather bandwidth scaled as Stata 12 scales it.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { percentileInclusive } from "./analysis-math";
import { worksheetPopulationStdev } from "./worksheet-spread-math";
import { needsExactWork } from "./exact-sample-statistics-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { normalDensity, normalQuantile } from "./distribution-math";
import { endsAround, studentReach, twoTailCritical } from "./student-reach-math";
import { normalInverse, quadraticForm, residualsAt, weightedCoefficients, type DesignData } from "./irls-math";
import { exactQuantileFit } from "./quantile-vertex-math";
import type { Matrix } from "./matrix-math";
import { finiteOrDivZero, testedRow, testedTable, type Reference } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

const MAX_FITS = 1000;
const STEP_TOLERANCE = 1e-6;
// statsmodels floors each |r| here before weighting by its inverse.
const RESIDUAL_FLOOR = 1e-6;
// The interval the Hall-Sheather bandwidth is chosen for: 95%.
const BANDWIDTH_ALPHA = 0.05;
const HALL_SHEATHER_NUMERATOR = 1.5;
const IQR_TO_SIGMA = 1.34;
const EPANECHNIKOV = 0.75;
const QUARTILES = [0.25, 0.75];
const ONE_THIRD = 1 / 3;
const TWO_THIRDS = 2 / 3;

/** A settled quantile regression: the coefficients, their covariance, the residuals, the bandwidth and the sparsity 1 / f. */
export interface QuantileFit {
  q: number;
  coefficients: number[];
  covariance: Matrix;
  residuals: number[];
  bandwidth: number;
  sparsity: number;
  pseudoRSquared: number;
}

interface Iteration {
  beta: number[];
  change: number;
  fits: number;
}

/** 1 / (|r| floored, times q below the fit or 1 − q above). */
function nextWeights(residuals: readonly number[], q: number): number[] {
  return residuals.map((r) => {
    const floored = Math.abs(r) < RESIDUAL_FLOOR ? (r >= 0 ? RESIDUAL_FLOOR : -RESIDUAL_FLOOR) : r;
    return 1 / Math.abs(floored < 0 ? q * floored : (1 - q) * floored);
  });
}

/** statsmodels' fits from `state` until no coefficient moves by more than STEP_TOLERANCE, at most MAX_FITS;
 *  a weighting with no single answer ends them where they are. */
function iterate(data: DesignData, q: number, weights: number[], state: Iteration): Iteration {
  if (state.change <= STEP_TOLERANCE || state.fits >= MAX_FITS) return state;
  const beta = weightedCoefficients(data, weights);
  if (isSpreadsheetErrorValue(beta)) return state;
  const change = Math.max(...beta.map((value, j) => Math.abs(value - (state.beta[j] ?? 0))));
  return iterate(data, q, nextWeights(residualsAt(data, beta), q), { beta, change, fits: state.fits + 1 });
}

const numberOrNaN = (value: number | SpreadsheetError): number => (typeof value === "number" ? value : Number.NaN);

/** Φ⁻¹, or not a number outside (0, 1). */
const quantileOrNaN = (p: number): number => (p > 0 && p < 1 ? normalQuantile(p) : Number.NaN);

const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

// The largest value is brought just below the top of the double range, so the smallest keep the most bits.
const TOP_POWER = 1000;

/** The power of two that brings the largest magnitude to about 2^TOP_POWER, where any value is past the plain scale; else 0. */
function scaleExponentOf(values: readonly number[]): number {
  return needsExactWork(values) ? TOP_POWER - Math.floor(Math.log2(largestMagnitude(values))) : 0;
}

/** A spread worked on the values brought by a power of two, which it scales with, to where `deciding` reach the top
 *  of the range; the power kept apart. Values past it scale to infinities the spread does not read. */
function scaledSpreadOf(values: number[], deciding: readonly number[], spreadOf: (scaled: number[]) => number): ScaledNumber {
  const exponent = scaleExponentOf(deciding);
  return { mantissa: spreadOf(values.map((value) => timesPowerOfTwo(value, exponent))), exponent: -exponent };
}

/** The residuals percentileInclusive interpolates between at each quartile. */
function quartileNeighbours(residuals: readonly number[]): number[] {
  const sorted = residuals.toSorted((a, b) => a - b);
  return QUARTILES.flatMap((share) => {
    const position = share * (sorted.length - 1);
    return [sorted[Math.floor(position)] ?? 0, sorted[Math.ceil(position)] ?? 0];
  });
}

/** The smaller of two scaled spreads, as Math.min; not a number where either is. */
function smallerOf(a: ScaledNumber, b: ScaledNumber): ScaledNumber {
  if (Number.isNaN(a.mantissa) || Number.isNaN(b.mantissa)) return { mantissa: Number.NaN, exponent: 0 };
  return timesPowerOfTwo(a.mantissa, a.exponent - b.exponent) < b.mantissa ? a : b;
}

/** statsmodels' `hall_sheather(n, q)` through Φ⁻¹, times min(σ of y, IQR of the residuals / 1.34), each spread at its
 *  own scale so neither underflows, the power restored last. */
function bandwidth(ys: number[], residuals: number[], q: number): number {
  const z = normalQuantile(q);
  const shape = (HALL_SHEATHER_NUMERATOR * normalDensity(z) ** 2) / (2 * z * z + 1);
  const raw = ys.length ** -ONE_THIRD * normalQuantile(1 - BANDWIDTH_ALPHA / 2) ** TWO_THIRDS * shape ** ONE_THIRD;
  const sigma = scaledSpreadOf(ys, ys, (scaled) => numberOrNaN(worksheetPopulationStdev(scaled)));
  const spread = smallerOf(sigma, scaledSpreadOf(residuals, quartileNeighbours(residuals), interquartileSigma));
  return timesPowerOfTwo(spread.mantissa * (quantileOrNaN(q + raw) - quantileOrNaN(q - raw)), spread.exponent);
}

function interquartileSigma(residuals: number[]): number {
  const [lower, upper] = QUARTILES.map((share) => numberOrNaN(percentileInclusive(residuals, share)));
  return ((upper ?? 0) - (lower ?? 0)) / IQR_TO_SIGMA;
}

const epanechnikov = (u: number): number => (Math.abs(u) <= 1 ? EPANECHNIKOV * (1 - u * u) : 0);

/** The Epanechnikov kernel density of the residuals at 0. */
function densityAtZero(residuals: readonly number[], h: number): number {
  return residuals.reduce((sum, r) => sum + epanechnikov(r / h), 0) / (residuals.length * h);
}

const product = (a: Matrix, b: Matrix): Matrix => a.map((row) => b[0]?.map((_, j) => row.reduce((sum, value, k) => sum + value * (b[k]?.[j] ?? 0), 0)) ?? []);

/** The sandwich A⁻¹(XᵀDX)A⁻¹ with A⁻¹ = (XᵀX)⁻¹. */
function sandwich(design: number[][], unweighted: Matrix, d: readonly number[]): Matrix {
  const middle = design.map((left) => design.map((right) => left.reduce((sum, x, row) => sum + x * (right[row] ?? 0) * (d[row] ?? 0), 0)));
  return product(product(unweighted, middle), unweighted);
}

/** Σ ρ_q(u), the check loss: q·u above 0 and (q − 1)·u below. */
export const checkLoss = (values: readonly number[], q: number): number => values.reduce((sum, u) => sum + (u < 0 ? (q - 1) * u : q * u), 0);

/** 1 − the fit's check loss over that of the sample quantile of y alone. */
function pseudoRSquared(ys: number[], residuals: readonly number[], q: number): number {
  const centre = numberOrNaN(percentileInclusive(ys, q));
  return (
    1 -
    checkLoss(residuals, q) /
      checkLoss(
        ys.map((y) => y - centre),
        q,
      )
  );
}

/** The quantile regression at q over the data; #NUM! for a collinear design or a search that does not end. */
export function fitQuantile(data: DesignData, q: number): Read<QuantileFit> {
  const unweighted = normalInverse(data.design);
  if (isSpreadsheetErrorValue(unweighted)) return unweighted;
  const start = { beta: data.design.map(() => 1), change: Number.POSITIVE_INFINITY, fits: 0 };
  const warm = iterate(
    data,
    q,
    data.ys.map(() => 1),
    start,
  );
  const optimum = exactQuantileFit(data, q, warm.beta);
  if (isSpreadsheetErrorValue(optimum)) return optimum;
  const { beta, residuals } = optimum;
  const h = bandwidth(data.ys, residuals, q);
  const density = densityAtZero(residuals, h);
  const d = residuals.map((r) => ((r > 0 ? q : 1 - q) / density) ** 2);
  const covariance = sandwich(data.design, unweighted, d);
  return { q, coefficients: beta, covariance, residuals, bandwidth: h, sparsity: 1 / density, pseudoRSquared: pseudoRSquared(data.ys, residuals, q) };
}

/** Student's t over the residual degrees of freedom, as statsmodels' QuantReg results use. */
const quantileReference = (fit: QuantileFit): Reference => ({ df: fit.residuals.length - fit.coefficients.length });

/** QUANTREG's spill: the coefficient table with t, then the pseudo R², bandwidth, sparsity, observations and degrees of freedom. */
export function quantileSummary(fit: QuantileFit, yName: CellValue, names: readonly CellValue[]): CellValue[][] {
  const reference = quantileReference(fit);
  const rows = ["const", ...names].map((label, j) => testedRow(label, fit.coefficients[j] ?? 0, Math.sqrt(fit.covariance[j]?.[j] ?? Number.NaN), reference));
  const [n, p] = [fit.residuals.length, fit.coefficients.length];
  return testedTable(
    yName,
    rows,
    [
      ["Pseudo R-squared", fit.pseudoRSquared],
      ["Bandwidth", fit.bandwidth],
      ["Sparsity", fit.sparsity],
      ["No. Observations", n],
      ["Df Residuals", n - p],
      ["Df Model", p - 1],
    ],
    reference,
  );
}

/** QUANTREG.PREDICT's header: statsmodels' summary_frame columns for the fitted quantile. */
export const QUANTILE_PREDICTION_HEADER: CellValue[] = ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper"];

/** The fitted quantile at one point (its x values; the constant's 1 is added), its standard error
 *  √(xᵀVx) and its interval at 1 − alpha from Student's t over the residual degrees of freedom. */
export function quantilePredictionRow(fit: QuantileFit, xs: readonly number[], alpha: number): CellValue[] {
  const point = [1, ...xs];
  const mean = point.reduce((sum, x, j) => sum + x * (fit.coefficients[j] ?? 0), 0);
  const error = Math.sqrt(quadraticForm(fit.covariance, point));
  const { df } = quantileReference(fit);
  const reach = df !== null && df > 0 ? studentReach(twoTailCritical(alpha, df), error) : Number.NaN;
  return [...[mean, error].map(finiteOrDivZero), ...endsAround(mean, reach, finiteOrDivZero)];
}
