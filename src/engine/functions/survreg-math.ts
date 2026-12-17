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
import { exactSum, roundedSum, scaledOf, sumOfProducts } from "./exact-residual-math";
import { maximise, type Curvature, type Maximum } from "./newton-math";
import { ERROR_LAWS, type Distribution, type ErrorLaw } from "./survreg-laws";
import { gramInverseOf, propagatedRounding } from "./survreg-floor";
import { heldLevel, nearestHolding } from "./survreg-start";
import { IDENTIFICATION_TESTS, type IdentificationTest, reportedJacobian, sandwich, settledWhenStalled } from "./survreg-stop";
import {
  exponentOfPieces,
  productOf,
  logTimePieces,
  coefficientsPerUnit,
  coefficientUnits,
  errorsPerUnit,
  covariateStandardOf,
  relativeLogs,
  residualsOf,
  termMagnitudes,
  unitInLastPlace,
  residualStandardOf,
  informativeRows,
  standardised,
  lineOf,
  type Scale,
  type ScaledFit,
} from "./survreg-scaling";
import { testedRow, testedTable } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

/** A preparation whose residuals are all rounding: the likelihood grows without bound as σ → 0 on that basis;
 *  informative names the rows that bound σ there (the events, and the subjects censored at or above them). */
interface Unbounded {
  unbounded: true;
  informative: boolean[];
}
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

/** A subject's share of the log-likelihood (less the −log t of an event, added back once the fit is done) and its
 *  law's first and second derivatives in u, at θ = (b, c), u = c·y − x̃·b. */
interface SubjectTerms {
  share: number;
  firstParts: readonly number[];
  second: number;
}

function subjectTerms(law: ErrorLaw, subject: ScaledSubject, theta: readonly number[]): SubjectTerms {
  const c = theta.at(-1) ?? 0;
  const u = standardisedAt(subject, theta);
  const { value, firstParts, second } = subject.event ? law.event(u) : law.censored(u);
  return { share: value + (subject.event ? Math.log(c) : 0), firstParts, second };
}

/** ∂u/∂θ for a subject: −x̃ for b, y for c. */
const derivativesOf = (subject: ScaledSubject): number[] => [...design(subject.x).map((value) => -value), subject.y];

/** The gradient Σ first·∂u/∂θ and the information −Σ second·∂u/∂θ_j·∂u/∂θ_h (with the events' 1/c and 1/c² for
 *  c), each entry summed exactly and rounded once: nearly parallel covariates leave small differences of large
 *  contributions, which decide a far censored subject's fit and the slopes' variances. */
function curvatureAt(law: ErrorLaw, subjects: readonly ScaledSubject[], theta: readonly number[]): Curvature {
  const terms = subjects.map((subject) => subjectTerms(law, subject, theta));
  const columns = theta.map((_, j) => subjects.map((subject) => derivativesOf(subject)[j] ?? 0));
  const width = theta.length - 1;
  const c = theta[width] ?? 0;
  const events = subjects.filter((subject) => subject.event).length;
  const firsts = terms.flatMap((term) => term.firstParts);
  const gradient = columns.map((column, j) =>
    sumOfProducts(
      j === width ? events / c : 0,
      firsts,
      terms.flatMap((term, i) => term.firstParts.map(() => column[i] ?? 0)),
    ),
  );
  const seconds = terms.map((term) => term.second);
  const information = columns.map((left, j) => columns.map((right, h) => tripleSum(j === width && h === width ? events / (c * c) : 0, seconds, left, right)));
  return { value: exactSum(terms.map((term) => term.share)), gradient, information };
}

/** start − Σ sᵢ·aᵢ·bᵢ rounded once: each triple product is kept as its exact parts at a power of two (so no part is
 *  subnormal or past the largest number), so the sum is the same in either order of a and b and the information
 *  symmetric. */
export function tripleSum(start: number, s: readonly number[], a: readonly number[], b: readonly number[]): number {
  const pieces = s.flatMap((value, i) =>
    productOf(scaledOf(-value), scaledOf(a[i] ?? 0)).flatMap(([part, power]) => productOf(scaledOf(part, power), scaledOf(b[i] ?? 0))),
  );
  return roundedSum([[start, 0], ...pieces]);
}

/** The start on the fitted scale: no effects, and c small enough that no |u| exceeds 1, where the laws'
 *  curvature (e^u for the Weibull) is still of the order of the others. A subject censored below the rest is left
 *  out: its survival is near 1 under every law, and counting it could start c too small to reach in Newton's steps. */
function startOf(subjects: readonly ScaledSubject[]): number[] {
  const reach = subjects.reduce((top, subject) => (subject.event || subject.y > 0 ? Math.max(top, Math.abs(subject.y)) : top), 1);
  return [...design(subjects[0]?.x ?? []).map(() => 0), 1 / reach];
}

/** J·Σ·Jᵀ. */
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
  const gramInverse = gramInverseOf(columns, basis);
  if (isSpreadsheetErrorValue(gramInverse)) return NUM_ERROR;
  const line = lineOf(columns, logs, basis, gramInverse);
  const residuals = residualsOf(columns, logs, line);
  const magnitudes = termMagnitudes(columns, logs, line);
  const propagated = propagatedRounding(columns, magnitudes.map(unitInLastPlace), basis, gramInverse);
  const residual = residualStandardOf(residuals, events, { magnitudes, basis, propagated });
  if (isSpreadsheetErrorValue(residual)) return { unbounded: true, informative: informativeRows(residuals, events) };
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

const maximumOn = (law: ErrorLaw, scaled: readonly ScaledSubject[], start: number[], test: IdentificationTest): Read<Maximum> =>
  maximise(
    { at: (theta) => curvatureAt(law, scaled, theta), feasible: (theta) => (theta.at(-1) ?? 0) > 0, settled: settledWhenStalled, identified: test },
    start,
  );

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
function survivedStart(law: ErrorLaw, subjects: readonly ScaledSubject[], start: number[], test: IdentificationTest): number[] | null {
  const events = subjects.filter((subject) => subject.event).length;
  const isStrong = (subject: ScaledSubject): boolean => !subject.event && slopeCurvature(law, subject, start) > events;
  const without = maximumOn(
    law,
    subjects.filter((subject) => !isStrong(subject)),
    start,
    test,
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
function firstMaximum(law: ErrorLaw, scaled: readonly ScaledSubject[], test: IdentificationTest): Read<Maximum> {
  const start = startOf(scaled);
  const first = maximumOn(law, scaled, start, test);
  const fallback = isSpreadsheetErrorValue(first) ? survivedStart(law, scaled, start, test) : null;
  return fallback ? maximumOn(law, scaled, fallback, test) : first;
}

/** The settled fit on one preparation of the subjects, carried to the data's scale. */
function fitOn(law: ErrorLaw, subjects: readonly AftSubject[], basis: readonly boolean[], test: IdentificationTest): Read<AftFit> | Unbounded {
  const prepared = scaledSubjects(subjects, basis);
  if (isSpreadsheetErrorValue(prepared) || isUnbounded(prepared)) return prepared;
  const maximum = firstMaximum(law, prepared.scaled, test);
  if (isSpreadsheetErrorValue(maximum)) return maximum;
  const { scale } = prepared;
  const c = maximum.theta.at(-1) ?? 0;
  const phi = maximum.theta.map((value, j) => (j === maximum.theta.length - 1 ? -Math.log(c) : value / c));
  const fit: ScaledFit = { ...scale, phi, covariance: sandwich(reportedJacobian(maximum.theta), maximum.covariance) };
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
 *  subject censored at or above it) the likelihood is unbounded and no preparation can change that: #NUM!. Both
 *  preparations are tried with each identification test in turn (survreg-stop.ts). */
export function fitAft(subjects: readonly AftSubject[], distribution: Distribution): Read<AftFit> {
  const law = ERROR_LAWS[distribution];
  if ((subjects[0]?.x.length ?? 0) + 1 > subjects.length) return NUM_ERROR;
  const fit = IDENTIFICATION_TESTS.reduce<Read<AftFit> | Unbounded>(
    (found, test) => (isSpreadsheetErrorValue(found) ? preparedFit(law, subjects, test) : found),
    NUM_ERROR,
  );
  return isUnbounded(fit) ? NUM_ERROR : fit;
}

function onInformative(law: ErrorLaw, subjects: readonly AftSubject[], onEvents: Unbounded, test: IdentificationTest): Read<AftFit> | Unbounded {
  const { informative } = onEvents;
  if (!informative.some((kept, i) => kept && !subjects[i]?.event)) return onEvents;
  const retried = fitOn(law, subjects, informative, test);
  return isUnbounded(retried) || isSpreadsheetErrorValue(retried) ? onEvents : retried;
}

/** The fit prepared on the events, else on every subject. Where the events' preparation is unbounded, the
 *  subjects censored at or above their line can still bound σ: prepared on those rows too, else unbounded. */
function preparedFit(law: ErrorLaw, subjects: readonly AftSubject[], test: IdentificationTest): Read<AftFit> | Unbounded {
  const onEvents = fitOn(
    law,
    subjects,
    subjects.map((subject) => subject.event),
    test,
  );
  if (isUnbounded(onEvents)) return onInformative(law, subjects, onEvents, test);
  if (!isSpreadsheetErrorValue(onEvents)) return onEvents;
  return fitOn(
    law,
    subjects,
    subjects.map(() => true),
    test,
  );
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
  const median = exponentOfPieces(logTimePieces(fit.scaled, x, ERROR_LAWS[distribution].median));
  return Number.isFinite(median) ? median : NUM_ERROR;
}
