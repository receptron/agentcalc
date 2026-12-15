/**
 * SURVREG's rules: the parametric accelerated failure time model log T = x·β + β₀ + σ·W, fitted by maximum
 * likelihood as lifelines' AFT fitters fit it (events contribute the density of T, censored subjects its
 * survival). Newton's method runs in b = β/σ, c = 1/σ, where the log-likelihood is concave for these
 * log-concave laws, so the damped steps settle on the unique maximum from any start; the coefficients and
 * their covariance are then carried back to β and lifelines' shape parameter by the delta method. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { maximise, zeroCurvature, type Curvature } from "./newton-math";
import type { Matrix } from "./matrix-math";
import { ERROR_LAWS, type Distribution, type ErrorLaw } from "./survreg-laws";
import { testedRow, testedTable } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

/** One subject: the logarithm of its duration, whether it ended by the event, and its covariates. */
export interface AftSubject {
  logTime: number;
  event: boolean;
  x: number[];
}

/** A fit in SURVREG's order: each covariate's coefficient, the intercept, then the shape lifelines reports. */
export interface AftFit {
  coefficients: number[];
  covariance: Matrix;
  logLikelihood: number;
}

/** The covariates followed by the intercept's 1. */
const design = (x: readonly number[]): number[] => [...x, 1];

/** One subject's share of the log-likelihood, gradient and information at θ = (b, c), u = c·y − x̃·b. */
function addSubject(state: Curvature, law: ErrorLaw, subject: AftSubject, theta: readonly number[]): void {
  const row = design(subject.x);
  const c = theta[row.length] ?? 0;
  const u = c * subject.logTime - row.reduce((sum, value, j) => sum + value * (theta[j] ?? 0), 0);
  const { value, first, second } = subject.event ? law.event(u) : law.censored(u);
  const events = subject.event ? 1 : 0;
  const slopes = [...row.map((value) => -value), subject.logTime];
  state.value += value + events * (Math.log(c) - subject.logTime);
  slopes.forEach((slope, j) => (state.gradient[j] = (state.gradient[j] ?? 0) + first * slope));
  state.gradient[row.length] = (state.gradient[row.length] ?? 0) + events / c;
  state.information.forEach((line, j) => line.forEach((_, h) => (line[h] = (line[h] ?? 0) - second * (slopes[j] ?? 0) * (slopes[h] ?? 0))));
  const corner = state.information[row.length];
  if (corner) corner[row.length] = (corner[row.length] ?? 0) + events / (c * c);
}

function curvatureAt(law: ErrorLaw, subjects: readonly AftSubject[], theta: readonly number[]): Curvature {
  const state = zeroCurvature(theta.length);
  subjects.forEach((subject) => addSubject(state, law, subject, theta));
  return state;
}

const meanOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The start: no covariate effect, the intercept at the mean log time and σ its spread (1 when there is none). */
function startOf(subjects: readonly AftSubject[]): number[] {
  const logs = subjects.map((subject) => subject.logTime);
  const mean = meanOf(logs);
  const spread = Math.sqrt(meanOf(logs.map((value) => (value - mean) ** 2)));
  const c = spread > 0 ? 1 / spread : 1;
  return [...(subjects[0]?.x ?? []).map(() => 0), mean * c, c];
}

/** The Jacobian of (β, β₀, shape) in (b, c): β = b/c, shape = sign · log σ = −sign · log c. */
function jacobian(theta: readonly number[], shapeSign: number): Matrix {
  const last = theta.length - 1;
  const c = theta[last] ?? 0;
  return theta.map((_, j) =>
    theta.map((_value, h) => {
      if (j === last) return h === last ? -shapeSign / c : 0;
      if (h === last) return -(theta[j] ?? 0) / (c * c);
      return j === h ? 1 / c : 0;
    }),
  );
}

/** J·Σ·Jᵀ. */
const sandwich = (outer: Matrix, inner: Matrix): Matrix =>
  outer.map((left) => outer.map((right) => left.reduce((sum, a, j) => sum + a * (inner[j] ?? []).reduce((part, b, h) => part + b * (right[h] ?? 0), 0), 0)));

/** A covariate's centre and spread; a constant one centres to 0s (spread 1), which leaves the information singular
 *  and is refused as not identified. */
interface Standard {
  centre: number;
  spread: number;
}

function standardsOf(subjects: readonly AftSubject[]): Standard[] {
  return (subjects[0]?.x ?? []).map((_, j) => {
    const column = subjects.map((subject) => subject.x[j] ?? 0);
    const centre = meanOf(column);
    const spread = Math.sqrt(meanOf(column.map((value) => (value - centre) ** 2)));
    return { centre, spread: spread > 0 ? spread : 1 };
  });
}

/** The subjects with each covariate centred and scaled, so that neither its offset nor its units decide whether
 *  Newton settles or the information looks singular. */
const standardised = (subjects: readonly AftSubject[], standards: readonly Standard[]): AftSubject[] =>
  subjects.map((subject) => ({ ...subject, x: subject.x.map((value, j) => (value - (standards[j]?.centre ?? 0)) / (standards[j]?.spread ?? 1)) }));

/** The linear map from the standardised design's (b, c) to the original's: b_j/spread_j, the intercept less
 *  Σ b_j·centre_j/spread_j, c unchanged. */
function unstandardising(standards: readonly Standard[]): Matrix {
  const width = standards.length;
  return Array.from({ length: width + 2 }, (_, j) =>
    Array.from({ length: width + 2 }, (_cell, h) => {
      const standard = standards[h];
      if (j === width && standard) return -standard.centre / standard.spread;
      if (j === h) return j < width ? 1 / (standard?.spread ?? 1) : 1;
      return 0;
    }),
  );
}

const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => row.reduce((sum, value, h) => sum + value * (vector[h] ?? 0), 0));

/** The maximum likelihood fit; #NUM! with fewer subjects than regression coefficients, when Newton does not settle
 *  (a law's scale running to 0 or infinity, separated data) or the covariates are not identified. */
export function fitAft(subjects: readonly AftSubject[], distribution: Distribution): Read<AftFit> {
  const law = ERROR_LAWS[distribution];
  const standards = standardsOf(subjects);
  if (standards.length + 1 > subjects.length) return NUM_ERROR;
  const fitted = standardised(subjects, standards);
  const maximum = maximise({ at: (theta) => curvatureAt(law, fitted, theta), feasible: (theta) => (theta.at(-1) ?? 0) > 0 }, startOf(fitted));
  if (isSpreadsheetErrorValue(maximum)) return maximum;
  const map = unstandardising(standards);
  const theta = times(map, maximum.theta);
  const c = theta.at(-1) ?? 0;
  const coefficients = theta.map((value, j) => (j === theta.length - 1 ? -law.shapeSign * Math.log(c) : value / c));
  const covariance = sandwich(jacobian(theta, law.shapeSign), sandwich(map, maximum.covariance));
  return { coefficients, covariance, logLikelihood: maximum.value };
}

// AIC is twice the parameters less twice the log-likelihood.
const AIC_WEIGHT = 2;

/** SURVREG's summary: per covariate, the intercept and the shape a coefficient row, then the log-likelihood and AIC. */
export function aftSummary(fit: AftFit, names: readonly CellValue[], distribution: Distribution): CellValue[][] {
  const labels = [...names, "Intercept", ERROR_LAWS[distribution].shapeName];
  const rows = labels.map((name, j) => testedRow(name, fit.coefficients[j] ?? 0, Math.sqrt(fit.covariance[j]?.[j] ?? Number.NaN), { df: null }));
  const aic = AIC_WEIGHT * fit.coefficients.length - AIC_WEIGHT * fit.logLikelihood;
  return testedTable(
    distribution,
    rows,
    [
      ["Log-likelihood", fit.logLikelihood],
      ["AIC", aic],
    ],
    { df: null },
  );
}

/** The median survival time at covariates x, e^(x·β + β₀ + σ·median(W)); #NUM! where it overflows. */
export function aftMedian(fit: AftFit, x: readonly number[], distribution: Distribution): CellValue {
  const law = ERROR_LAWS[distribution];
  const row = design(x);
  const sigma = Math.exp(law.shapeSign * (fit.coefficients[row.length] ?? 0));
  const median = Math.exp(row.reduce((sum, value, j) => sum + value * (fit.coefficients[j] ?? 0), 0) + sigma * law.median);
  return Number.isFinite(median) ? median : NUM_ERROR;
}
