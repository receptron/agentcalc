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
import { exactSum } from "./exact-residual-math";
import { maximise, zeroCurvature, type Curvature, type Maximum } from "./newton-math";
import type { Matrix } from "./matrix-math";
import { ERROR_LAWS, type Distribution, type ErrorLaw } from "./survreg-laws";
import { heldLevel, nearestHolding } from "./survreg-start";
import {
  logTimeAt,
  coefficientsPerUnit,
  coefficientUnits,
  errorsPerUnit,
  covariateStandardOf,
  relativeLogs,
  residualsOf,
  SMALLEST_NORMAL,
  termMagnitudes,
  residualStandardOf,
  standardised,
  lineOf,
  type Scale,
  type ScaledFit,
} from "./survreg-scaling";
import { testedRow, testedTable } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

/** A preparation whose residuals are all rounding: the likelihood grows without bound as σ → 0, whatever the basis. */
interface Unbounded {
  unbounded: true;
}
const UNBOUNDED: Unbounded = { unbounded: true };
const isUnbounded = (value: object): value is Unbounded => "unbounded" in value;

/** One subject: its duration (above 0), whether it ended by the event, and its covariates. */
export interface AftSubject {
  duration: number;
  event: boolean;
  x: number[];
}

/** A fit in SURVREG's order (each covariate's coefficient, the intercept, then the shape lifelines reports), each
 *  per its unit (a slope is its value per unit over its covariate's spread), with
 *  their standard errors and the log-likelihood, and the fit on the standardised scale that predictions use. */
export interface AftFit {
  coefficients: number[];
  units: number[];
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

/** Adds one subject's gradient and information at θ = (b, c), u = c·y − x̃·b, and answers its share of the
 *  log-likelihood (less the −log t of each event, added back once the fit is done). */
function addSubject(state: Curvature, law: ErrorLaw, subject: ScaledSubject, theta: readonly number[]): number {
  const row = design(subject.x);
  const c = theta[row.length] ?? 0;
  const u = standardisedAt(subject, theta);
  const { value, first, second } = subject.event ? law.event(u) : law.censored(u);
  const events = subject.event ? 1 : 0;
  const slopes = [...row.map((value) => -value), subject.y];
  const share = value + events * Math.log(c);
  slopes.forEach((slope, j) => (state.gradient[j] = (state.gradient[j] ?? 0) + first * slope));
  state.gradient[row.length] = (state.gradient[row.length] ?? 0) + events / c;
  state.information.forEach((line, j) => line.forEach((_, h) => (line[h] = (line[h] ?? 0) - second * (slopes[j] ?? 0) * (slopes[h] ?? 0))));
  const corner = state.information[row.length];
  if (corner) corner[row.length] = (corner[row.length] ?? 0) + events / (c * c);
  return share;
}

function curvatureAt(law: ErrorLaw, subjects: readonly ScaledSubject[], theta: readonly number[]): Curvature {
  const state = zeroCurvature(theta.length);
  const shares = subjects.map((subject) => addSubject(state, law, subject, theta));
  return { ...state, value: exactSum(shares) };
}

/** The start on the fitted scale: no effects, and c small enough that no |u| exceeds 1, where the laws'
 *  curvature (e^u for the Weibull) is still of the order of the others. A subject censored below the rest is left
 *  out: its survival is near 1 under every law, and counting it could start c too small to reach in Newton's steps. */
function startOf(subjects: readonly ScaledSubject[]): number[] {
  const reach = subjects.reduce((top, subject) => (subject.event || subject.y > 0 ? Math.max(top, Math.abs(subject.y)) : top), 1);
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

/** The subjects on the fitted scale (survreg-scaling.ts), with the scale: the covariates standardised and the log
 *  times' line fitted over the basis rows; #NUM! where the covariates are collinear there. */
function scaledSubjects(subjects: readonly AftSubject[], basis: readonly boolean[]): Read<{ scaled: ScaledSubject[]; scale: Scale }> | Unbounded {
  const events = subjects.map((subject) => subject.event);
  const covariates = (subjects[0]?.x ?? []).map((_, j) =>
    covariateStandardOf(
      subjects.map((subject) => subject.x[j] ?? 0),
      basis,
    ),
  );
  const columns = covariates.map((standard, j) => subjects.map((subject) => standardised(subject.x[j] ?? 0, standard)));
  const { logs, reference } = relativeLogs(
    subjects.map((subject) => subject.duration),
    Math.max(0, events.indexOf(true)),
  );
  const line = lineOf(columns, logs, basis);
  if (isSpreadsheetErrorValue(line)) return NUM_ERROR;
  const residuals = residualsOf(columns, logs, line);
  const residual = residualStandardOf(residuals, events, { magnitudes: termMagnitudes(columns, logs, line), basis });
  if (isSpreadsheetErrorValue(residual)) return UNBOUNDED;
  const time = { centre: reference + line.level + residual.centre, spread: residual.spread };
  const scaled = subjects.map((subject, i) => ({
    y: standardised(residuals[i] ?? 0, residual),
    event: subject.event,
    x: columns.map((column) => column[i] ?? 0),
  }));
  return { scaled, scale: { covariates, time, trend: line.slopes } };
}

/** The log-likelihood on the data's scale: each event's density in t carries 1/(r·t) beside the fitted scale's. */
function dataLogLikelihood(scaledValue: number, subjects: readonly AftSubject[], timeSpread: number): number {
  const events = subjects.filter((subject) => subject.event);
  return exactSum([scaledValue, -events.length * Math.log(timeSpread), ...events.map((subject) => -Math.log(subject.duration))]);
}

/** The rescaling of a fit: each covariate's factor and the log times' (c). */
interface Rescaling {
  covariates: number[];
  time: number;
}

const maximumOn = (law: ErrorLaw, scaled: readonly ScaledSubject[], start: number[]): Read<Maximum> =>
  maximise({ at: (theta) => curvatureAt(law, scaled, theta), feasible: (theta) => (theta.at(-1) ?? 0) > 0 }, start);

const squaredLength = (x: readonly number[]): number => x.reduce((sum, value) => sum + value * value, 0);

/** A subject's standardised log time at θ = (b, c): u = c·y − x̃·b. */
function standardisedAt(subject: ScaledSubject, theta: readonly number[]): number {
  const c = theta.at(-1) ?? 0;
  return c * subject.y - design(subject.x).reduce((sum, value, j) => sum + value * (theta[j] ?? 0), 0);
}

/** A censored subject's curvature in the slopes at θ: its law's at u, times |x̃|². */
const slopeCurvature = (law: ErrorLaw, subject: ScaledSubject, theta: readonly number[]): number =>
  Math.abs(law.censored(standardisedAt(subject, theta)).second) * squaredLength(subject.x);

/** The fallback start (survreg-start.ts): the maximum without the censored subjects whose curvature in the slopes at
 *  the start outweighs all the events' (each at most of order 1), with the slopes nearest its that hold each of them
 *  where its own curvature falls to one event's; null where no slopes hold them all. */
function survivedStart(law: ErrorLaw, subjects: readonly ScaledSubject[], start: number[]): number[] | null {
  const events = subjects.filter((subject) => subject.event).length;
  const isStrong = (subject: ScaledSubject): boolean => !subject.event && slopeCurvature(law, subject, start) > events;
  const without = maximumOn(
    law,
    subjects.filter((subject) => !isStrong(subject)),
    start,
  );
  const reference = isSpreadsheetErrorValue(without) ? start : without.theta;
  const width = reference.length - 2;
  const [intercept = 0, c = 0] = reference.slice(width);
  const lawCurvature = (u: number): number => Math.abs(law.censored(u).second);
  const held = subjects
    .filter(isStrong)
    .map((subject) => ({ x: subject.x, target: c * subject.y - intercept - heldLevel(lawCurvature, squaredLength(subject.x)) }));
  const b = nearestHolding(held, reference.slice(0, width));
  return b ? [...b, intercept, c] : null;
}

/** The maximum from the start, else, where that start's information is singular, from the survived start. */
function firstMaximum(law: ErrorLaw, scaled: readonly ScaledSubject[]): Read<Maximum> {
  const start = startOf(scaled);
  const first = maximumOn(law, scaled, start);
  const fallback = isSpreadsheetErrorValue(first) ? survivedStart(law, scaled, start) : null;
  return fallback ? maximumOn(law, scaled, fallback) : first;
}

// Half the largest number: a spread divided down to it stays finite through the rounding of the division.
const LARGEST_SPREAD = Number.MAX_VALUE / 2;

/** The factor nearest the one asked for that keeps spread/factor a finite normal spread (as far as the rescaling can
 *  go where the spread is subnormal), else 1. */
const representable = (factor: number, spread: number): number => {
  if (!(Number.isFinite(factor) && factor > 0)) return 1;
  const kept = Math.min(Math.max(factor, spread / LARGEST_SPREAD), spread / SMALLEST_NORMAL);
  const rescaled = spread / kept;
  return Number.isFinite(rescaled) && rescaled >= SMALLEST_NORMAL ? kept : 1;
};

/** The rescaling that brings each slope's standard error and c to 1, where the spreads they divide stay representable. */
function rescalingOf(maximum: Maximum, scale: Scale): Rescaling {
  const covariates = scale.covariates.map((standard, j) => representable(Math.sqrt(maximum.covariance[j]?.[j] ?? Number.NaN), standard.spread));
  return { covariates, time: representable(maximum.theta.at(-1) ?? 1, scale.time.spread) };
}

const rescaledSubjects = (scaled: readonly ScaledSubject[], { covariates, time }: Rescaling): ScaledSubject[] =>
  scaled.map((subject) => ({ y: subject.y * time, event: subject.event, x: subject.x.map((value, j) => value * (covariates[j] ?? 1)) }));

/** θ in the rescaled fit's terms: b_j over its factor, c over the time's, the intercept as it is. */
const rescaledTheta = (theta: readonly number[], { covariates, time }: Rescaling): number[] =>
  theta.map((value, j) => (j < covariates.length ? value / (covariates[j] ?? 1) : j === theta.length - 1 ? value / time : value));

/** The maximum refitted once on subjects rescaled so that each slope's standard error and c are 1: Newton's step
 *  tolerance is absolute, so the first fit can stop short where a parameter is far smaller than 1 (c started tiny,
 *  a covariate standardised far out); in the rescaled terms the tolerance is a share of each standard error. The
 *  refit only refines: where it does not settle (a likelihood flat to rounding along a far subject), the first stands. */
function settledMaximum(law: ErrorLaw, scaled: readonly ScaledSubject[], maximum: Maximum, scale: Scale): { maximum: Maximum; rescaling: Rescaling } {
  const rescaling = rescalingOf(maximum, scale);
  const refit = maximumOn(law, rescaledSubjects(scaled, rescaling), rescaledTheta(maximum.theta, rescaling));
  if (!isSpreadsheetErrorValue(refit)) return { maximum: refit, rescaling };
  return { maximum, rescaling: { covariates: rescaling.covariates.map(() => 1), time: 1 } };
}

/** The scale the settled maximum lies on: each covariate's spread and the time spread divided by their factors,
 *  and the line per standardised unit with them. */
function rescaledScale(scale: Scale, { covariates, time }: Rescaling): Scale {
  return {
    covariates: scale.covariates.map((standard, j) => ({ centre: standard.centre, spread: standard.spread / (covariates[j] ?? 1) })),
    time: { centre: scale.time.centre, spread: scale.time.spread / time },
    trend: scale.trend.map((slope, j) => slope / (covariates[j] ?? 1)),
  };
}

/** The settled fit on one preparation of the subjects, carried to the data's scale. */
function fitOn(law: ErrorLaw, subjects: readonly AftSubject[], basis: readonly boolean[]): Read<AftFit> | Unbounded {
  const prepared = scaledSubjects(subjects, basis);
  if (isSpreadsheetErrorValue(prepared) || isUnbounded(prepared)) return prepared;
  const first = firstMaximum(law, prepared.scaled);
  if (isSpreadsheetErrorValue(first)) return first;
  const settledFit = settledMaximum(law, prepared.scaled, first, prepared.scale);
  const { maximum } = settledFit;
  const scale = rescaledScale(prepared.scale, settledFit.rescaling);
  const c = maximum.theta.at(-1) ?? 0;
  const phi = maximum.theta.map((value, j) => (j === maximum.theta.length - 1 ? -Math.log(c) : value / c));
  const fit: ScaledFit = { ...scale, phi, covariance: sandwich(jacobian(maximum.theta), maximum.covariance) };
  const perUnit = coefficientsPerUnit(fit);
  const coefficients = perUnit.map((value, j) => (j === perUnit.length - 1 ? law.shapeSign * value : value));
  const logLikelihood = dataLogLikelihood(maximum.value, subjects, scale.time.spread);
  return { coefficients, units: coefficientUnits(fit), errors: errorsPerUnit(fit), logLikelihood, scaled: fit };
}

/** The maximum likelihood fit; #NUM! with fewer subjects than regression coefficients, when Newton does not settle
 *  (a law's scale running to 0 or infinity, separated data) or the covariates are not identified. The fit is
 *  prepared on the events first (a censored subject far from them barely moves the fit, so it should not set the
 *  scale or the line), then, where that start does not settle (a censored subject far above the events' line pulls
 *  the answer far from it), on every subject. Where the events' residuals are all rounding (an exact line, with no
 *  subject censored at or above it) the likelihood is unbounded and no preparation can change that: #NUM!. */
export function fitAft(subjects: readonly AftSubject[], distribution: Distribution): Read<AftFit> {
  const law = ERROR_LAWS[distribution];
  if ((subjects[0]?.x.length ?? 0) + 1 > subjects.length) return NUM_ERROR;
  const onEvents = fitOn(
    law,
    subjects,
    subjects.map((subject) => subject.event),
  );
  if (isUnbounded(onEvents)) return NUM_ERROR;
  if (!isSpreadsheetErrorValue(onEvents)) return onEvents;
  const onAll = fitOn(
    law,
    subjects,
    subjects.map(() => true),
  );
  return isUnbounded(onAll) ? NUM_ERROR : onAll;
}

// The row's columns in the coefficient's units (coef, std err and the interval); z and p are unitless.
const UNIT_COLUMNS = new Set([1, 2, 5, 6]);

/** A row formed per unit, its value columns divided by the unit: z and p come from the unrounded ratio. */
const inUnit = (row: CellValue[], unit: number): CellValue[] =>
  row.map((cell, column) => (UNIT_COLUMNS.has(column) && typeof cell === "number" ? cell / unit : cell));

// AIC is twice the parameters less twice the log-likelihood.
const AIC_WEIGHT = 2;

/** SURVREG's summary: per covariate, the intercept and the shape a coefficient row, then the log-likelihood and AIC. */
export function aftSummary(fit: AftFit, names: readonly CellValue[], distribution: Distribution): CellValue[][] {
  const labels = [...names, "Intercept", ERROR_LAWS[distribution].shapeName];
  const rows = labels.map((name, j) => inUnit(testedRow(name, fit.coefficients[j] ?? 0, fit.errors[j] ?? Number.NaN, { df: null }), fit.units[j] ?? 1));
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
