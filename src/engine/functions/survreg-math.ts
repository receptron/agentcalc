/**
 * SURVREG's rules: the parametric accelerated failure time model log T = x·β + β₀ + σ·W, fitted by maximum
 * likelihood as lifelines' AFT fitters fit it (events contribute the density of T, censored subjects its
 * survival). The fit runs on standardised covariates and log times (survreg-scaling.ts). There Newton's method
 * runs in b = β′/σ′, c = 1/σ′, where the log-likelihood is concave for these log-concave laws, so the damped
 * steps settle on the unique maximum; the coefficients and their covariance are carried to (β′, β′₀, log σ′) by
 * the delta method, then to the data's scale and lifelines' shape parameter. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { maximise, zeroCurvature, type Curvature, type Maximum } from "./newton-math";
import type { Matrix } from "./matrix-math";
import { ERROR_LAWS, type Distribution, type ErrorLaw } from "./survreg-laws";
import {
  logTimeAt,
  originalCoefficients,
  originalErrors,
  covariateStandardOf,
  relativeLogs,
  residualsOf,
  residualStandardOf,
  standardised,
  lineOf,
  type Line,
  type Scale,
  type ScaledFit,
} from "./survreg-scaling";
import { testedRow, testedTable } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

/** One subject: its duration (above 0), whether it ended by the event, and its covariates. */
export interface AftSubject {
  duration: number;
  event: boolean;
  x: number[];
}

/** A fit in SURVREG's order (each covariate's coefficient, the intercept, then the shape lifelines reports) with
 *  their standard errors and the log-likelihood, and the fit on the standardised scale that predictions use. */
export interface AftFit {
  coefficients: number[];
  errors: number[];
  logLikelihood: number;
  scaled: ScaledFit;
}

/** A subject on the fitted scale: its standardised log time y, its event and its standardised covariates. */
interface ScaledSubject {
  y: number;
  event: boolean;
  x: number[];
}

/** The covariates followed by the intercept's 1. */
const design = (x: readonly number[]): number[] => [...x, 1];

/** One subject's share of the log-likelihood (less the −log t of each event, added back once the fit is done),
 *  gradient and information at θ = (b, c), u = c·y − x̃·b. */
function addSubject(state: Curvature, law: ErrorLaw, subject: ScaledSubject, theta: readonly number[]): void {
  const row = design(subject.x);
  const c = theta[row.length] ?? 0;
  const u = c * subject.y - row.reduce((sum, value, j) => sum + value * (theta[j] ?? 0), 0);
  const { value, first, second } = subject.event ? law.event(u) : law.censored(u);
  const events = subject.event ? 1 : 0;
  const slopes = [...row.map((value) => -value), subject.y];
  state.value += value + events * Math.log(c);
  slopes.forEach((slope, j) => (state.gradient[j] = (state.gradient[j] ?? 0) + first * slope));
  state.gradient[row.length] = (state.gradient[row.length] ?? 0) + events / c;
  state.information.forEach((line, j) => line.forEach((_, h) => (line[h] = (line[h] ?? 0) - second * (slopes[j] ?? 0) * (slopes[h] ?? 0))));
  const corner = state.information[row.length];
  if (corner) corner[row.length] = (corner[row.length] ?? 0) + events / (c * c);
}

function curvatureAt(law: ErrorLaw, subjects: readonly ScaledSubject[], theta: readonly number[]): Curvature {
  const state = zeroCurvature(theta.length);
  subjects.forEach((subject) => addSubject(state, law, subject, theta));
  return state;
}

/** The start on the fitted scale: no effects, and c small enough that no |u| exceeds 1, where the laws'
 *  curvature (e^u for the Weibull) is still of the order of the others. */
function startOf(subjects: readonly ScaledSubject[]): number[] {
  const reach = subjects.reduce((top, subject) => Math.max(top, Math.abs(subject.y)), 1);
  return [...design(subjects[0]?.x ?? []).map(() => 0), 1 / reach];
}

/** The Jacobian of (β′, β′₀, log σ′) in (b, c): β′ = b/c, log σ′ = −log c. */
function jacobian(theta: readonly number[]): Matrix {
  const last = theta.length - 1;
  const c = theta[last] ?? 0;
  return theta.map((_, j) =>
    theta.map((_value, h) => {
      if (j === last) return h === last ? -1 / c : 0;
      if (h === last) return -(theta[j] ?? 0) / (c * c);
      return j === h ? 1 / c : 0;
    }),
  );
}

/** J·Σ·Jᵀ. */
const sandwich = (outer: Matrix, inner: Matrix): Matrix =>
  outer.map((left) => outer.map((right) => left.reduce((sum, a, j) => sum + a * (inner[j] ?? []).reduce((part, b, h) => part + b * (right[h] ?? 0), 0), 0)));

/** The line of the log times on the covariates: the events' where they identify it (an early censored subject
 *  barely moves the fit, so it should not bend the line), else every subject's; #NUM! where the covariates are
 *  collinear. */
function logTimeLine(columns: readonly number[][], logs: readonly number[], events: readonly boolean[]): Read<Line> {
  const observed = lineOf(columns, logs, events);
  if (!isSpreadsheetErrorValue(observed)) return observed;
  const all = lineOf(
    columns,
    logs,
    logs.map(() => true),
  );
  return isSpreadsheetErrorValue(all) ? NUM_ERROR : all;
}

/** The subjects on the fitted scale (survreg-scaling.ts), with the scale; #NUM! where the covariates are collinear. */
function scaledSubjects(subjects: readonly AftSubject[]): Read<{ scaled: ScaledSubject[]; scale: Scale }> {
  const events = subjects.map((subject) => subject.event);
  const covariates = (subjects[0]?.x ?? []).map((_, j) =>
    covariateStandardOf(
      subjects.map((subject) => subject.x[j] ?? 0),
      events,
    ),
  );
  const columns = covariates.map((standard, j) => subjects.map((subject) => standardised(subject.x[j] ?? 0, standard)));
  const { logs, reference } = relativeLogs(subjects.map((subject) => subject.duration));
  const line = logTimeLine(columns, logs, events);
  if (isSpreadsheetErrorValue(line)) return line;
  const { slopes: trend, level } = line;
  const residuals = residualsOf(columns, logs, line);
  const residual = residualStandardOf(residuals, events, logs);
  if (isSpreadsheetErrorValue(residual)) return residual;
  const time = { centre: reference + level + residual.centre, spread: residual.spread };
  const scaled = subjects.map((subject, i) => ({
    y: standardised(residuals[i] ?? 0, residual),
    event: subject.event,
    x: columns.map((column) => column[i] ?? 0),
  }));
  return { scaled, scale: { covariates, time, trend } };
}

/** The log-likelihood on the data's scale: each event's density in t carries 1/(r·t) beside the fitted scale's. */
function dataLogLikelihood(scaledValue: number, subjects: readonly AftSubject[], timeSpread: number): number {
  const events = subjects.filter((subject) => subject.event);
  return scaledValue - events.length * Math.log(timeSpread) - events.reduce((sum, subject) => sum + Math.log(subject.duration), 0);
}

// Newton's tolerance is absolute, so it is only relative where c is near 1: a fit settling with c outside this
// factor of 1 is refitted with the log times rescaled by c, at most REFITS times.
const SETTLED_SCALE = 2;
const REFITS = 3;

/** The maximum, refitted on log times rescaled by the fitted c until c settles near 1, with the product of the
 *  rescalings (the time spread is divided by it). */
function settledMaximum(law: ErrorLaw, scaled: readonly ScaledSubject[], start: number[], refits: number): Read<{ maximum: Maximum; factor: number }> {
  const maximum = maximise({ at: (theta) => curvatureAt(law, scaled, theta), feasible: (theta) => (theta.at(-1) ?? 0) > 0 }, start);
  if (isSpreadsheetErrorValue(maximum)) return maximum;
  const c = maximum.theta.at(-1) ?? 1;
  if (refits === 0 || Math.abs(Math.log(c)) <= Math.log(SETTLED_SCALE)) return { maximum, factor: 1 };
  const rescaled = scaled.map((subject) => ({ ...subject, y: subject.y * c }));
  const refit = settledMaximum(law, rescaled, [...maximum.theta.slice(0, -1), 1], refits - 1);
  return isSpreadsheetErrorValue(refit) ? refit : { maximum: refit.maximum, factor: refit.factor * c };
}

/** The maximum likelihood fit; #NUM! with fewer subjects than regression coefficients, when Newton does not settle
 *  (a law's scale running to 0 or infinity, separated data) or the covariates are not identified. */
export function fitAft(subjects: readonly AftSubject[], distribution: Distribution): Read<AftFit> {
  const law = ERROR_LAWS[distribution];
  if ((subjects[0]?.x.length ?? 0) + 1 > subjects.length) return NUM_ERROR;
  const prepared = scaledSubjects(subjects);
  if (isSpreadsheetErrorValue(prepared)) return prepared;
  const settledFit = settledMaximum(law, prepared.scaled, startOf(prepared.scaled), REFITS);
  if (isSpreadsheetErrorValue(settledFit)) return settledFit;
  const { maximum, factor } = settledFit;
  const scale = { ...prepared.scale, time: { ...prepared.scale.time, spread: prepared.scale.time.spread / factor } };
  const c = maximum.theta.at(-1) ?? 0;
  const phi = maximum.theta.map((value, j) => (j === maximum.theta.length - 1 ? -Math.log(c) : value / c));
  const fit: ScaledFit = { ...scale, phi, covariance: sandwich(jacobian(maximum.theta), maximum.covariance) };
  const original = originalCoefficients(fit);
  const coefficients = original.map((value, j) => (j === original.length - 1 ? law.shapeSign * value : value));
  return { coefficients, errors: originalErrors(fit), logLikelihood: dataLogLikelihood(maximum.value, subjects, scale.time.spread), scaled: fit };
}

// AIC is twice the parameters less twice the log-likelihood.
const AIC_WEIGHT = 2;

/** SURVREG's summary: per covariate, the intercept and the shape a coefficient row, then the log-likelihood and AIC. */
export function aftSummary(fit: AftFit, names: readonly CellValue[], distribution: Distribution): CellValue[][] {
  const labels = [...names, "Intercept", ERROR_LAWS[distribution].shapeName];
  const rows = labels.map((name, j) => testedRow(name, fit.coefficients[j] ?? 0, fit.errors[j] ?? Number.NaN, { df: null }));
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
  const median = Math.exp(logTimeAt(fit.scaled, x, ERROR_LAWS[distribution].median));
  return Number.isFinite(median) ? median : NUM_ERROR;
}
