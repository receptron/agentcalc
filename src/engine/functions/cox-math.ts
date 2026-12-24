/**
 * COXPH's rules, as statsmodels' `PHReg(durations, X, status=events, ties, strata).fit()`: the Cox
 * proportional hazards model, maximising the partial likelihood by Newton's method from β = 0, with tied
 * event times handled by Breslow's approximation or Efron's, each stratum its own baseline. Its summary:
 * per covariate the coefficient, the hazard ratio, the standard error, z, p and the 95% interval for the
 * ratio, then the log partial likelihood, its value at β = 0, the likelihood-ratio test, the observations
 * and the events. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import type { Matrix } from "./matrix-math";
import { maximise, zeroCurvature, type Curvature } from "./newton-math";
import { scaledLinear } from "./logit-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { finiteOrDivZero, rowInColumnUnits, testedRow } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

export const TIES = ["breslow", "efron"] as const;
type Ties = (typeof TIES)[number];

/** One subject: when it left the study, whether by the event, its stratum and its covariates. */
export interface CoxSubject {
  duration: number;
  event: boolean;
  stratum: number;
  x: number[];
}

/** A fit: the coefficients, their covariance, and the log partial likelihood there and at β = 0. */
export interface CoxFit {
  coefficients: number[];
  covariance: Matrix;
  logLikelihood: number;
  nullLogLikelihood: number;
}

/** Running sums over a set of subjects, Σw, Σw·x and Σw·x·xᵀ with w = e^(η − scale), the scale the highest η so far
 *  so that no weight overflows and the largest is never lost to underflow. */
interface Sums {
  scale: number;
  s0: number;
  s1: number[];
  s2: Matrix;
}

const emptySums = (size: number): Sums => ({
  scale: -Infinity,
  s0: 0,
  s1: Array.from({ length: size }, () => 0),
  s2: Array.from({ length: size }, () => Array.from({ length: size }, () => 0)),
});

/** The sums multiplied by `factor`, in place. */
function rescale(sums: Sums, factor: number): void {
  sums.s0 *= factor;
  sums.s1.forEach((value, j) => (sums.s1[j] = value * factor));
  sums.s2.forEach((row) => row.forEach((value, h) => (row[h] = value * factor)));
}

function addSubject(sums: Sums, x: readonly number[], predictor: number): void {
  if (predictor > sums.scale) {
    rescale(sums, sums.s0 === 0 ? 0 : Math.exp(sums.scale - predictor));
    sums.scale = predictor;
  }
  const weight = Math.exp(predictor - sums.scale);
  sums.s0 += weight;
  x.forEach((value, j) => {
    sums.s1[j] = (sums.s1[j] ?? 0) + weight * value;
    const row = sums.s2[j];
    if (row) x.forEach((other, h) => (row[h] = (row[h] ?? 0) + weight * value * other));
  });
}

/** The sums of the risk set less a share of the tied events' sums (Efron's k/d), on the risk set's scale. */
function lessShare(risk: Sums, tied: Sums, share: number): Sums {
  const part = share * Math.exp(tied.scale - risk.scale);
  return {
    scale: risk.scale,
    s0: risk.s0 - part * tied.s0,
    s1: risk.s1.map((value, j) => value - part * (tied.s1[j] ?? 0)),
    s2: risk.s2.map((row, j) => row.map((value, h) => value - part * (tied.s2[j]?.[h] ?? 0))),
  };
}

/** The curvature, with the uncentred second moments S2/S0 the information is the variance part of. */
interface CoxCurvature extends Curvature {
  moments: number[];
}

/** One denominator's share: −log S0 in the value, −S1/S0 in the gradient, S2/S0 − S1S1ᵀ/S0² in the information. */
function subtractDenominator(state: CoxCurvature, sums: Sums): void {
  state.value -= Math.log(sums.s0) + sums.scale;
  const mean = sums.s1.map((value) => value / sums.s0);
  state.gradient.forEach((_, j) => (state.gradient[j] = (state.gradient[j] ?? 0) - (mean[j] ?? 0)));
  state.moments.forEach((_, j) => (state.moments[j] = (state.moments[j] ?? 0) + (sums.s2[j]?.[j] ?? 0) / sums.s0));
  state.information.forEach((row, j) => row.forEach((_, h) => (row[h] = (row[h] ?? 0) + (sums.s2[j]?.[h] ?? 0) / sums.s0 - (mean[j] ?? 0) * (mean[h] ?? 0))));
}

/** The shares of the denominators at one event time with `count` events: all the risk set (Breslow), or
 *  the risk set less k/d of the tied events for k = 0 … d − 1 (Efron). */
const denominatorShares = (ties: Ties, count: number): number[] => Array.from({ length: count }, (_, k) => (ties === "efron" ? k / count : 0));

/** The subjects of one stratum, latest first, grouped by duration. */
function timeGroups(subjects: readonly CoxSubject[]): CoxSubject[][] {
  const sorted = subjects.toSorted((a, b) => b.duration - a.duration);
  return sorted.reduce<CoxSubject[][]>((groups, subject) => {
    const last = groups.at(-1);
    if (last && last[0]?.duration === subject.duration) last.push(subject);
    else groups.push([subject]);
    return groups;
  }, []);
}

/** One stratum's share of the log partial likelihood, its gradient and information. */
function addStratum(state: CoxCurvature, groups: readonly CoxSubject[][], beta: readonly number[], ties: Ties): void {
  const risk = emptySums(beta.length);
  groups.forEach((group) => {
    group.forEach((subject) => addSubject(risk, subject.x, eta(subject, beta)));
    const events = group.filter((subject) => subject.event);
    if (events.length === 0) return;
    const tied = emptySums(beta.length);
    events.forEach((subject) => {
      addSubject(tied, subject.x, eta(subject, beta));
      state.value += eta(subject, beta);
      subject.x.forEach((value, j) => (state.gradient[j] = (state.gradient[j] ?? 0) + value));
    });
    denominatorShares(ties, events.length).forEach((share) => subtractDenominator(state, lessShare(risk, tied, share)));
  });
}

const eta = (subject: CoxSubject, beta: readonly number[]): number => subject.x.reduce((sum, value, j) => sum + value * (beta[j] ?? 0), 0);

/** The subjects of each stratum, grouped by duration. */
function strata(subjects: readonly CoxSubject[]): CoxSubject[][][] {
  const byStratum = new Map<number, CoxSubject[]>();
  subjects.forEach((subject) => {
    const members = byStratum.get(subject.stratum);
    if (members) members.push(subject);
    else byStratum.set(subject.stratum, [subject]);
  });
  return [...byStratum.values()].map(timeGroups);
}

/** The log partial likelihood with its gradient and information at β. */
function curvatureAt(grouped: readonly CoxSubject[][][], beta: readonly number[], ties: Ties): CoxCurvature {
  const state = { ...zeroCurvature(beta.length), moments: beta.map(() => 0) };
  grouped.forEach((groups) => addStratum(state, groups, beta, ties));
  return state;
}

/** Each covariate less its mean, which leaves β and the partial likelihood as they are but keeps the information's
 *  subtraction from cancelling. */
function centred(subjects: readonly CoxSubject[]): CoxSubject[] {
  const means = (subjects[0]?.x ?? []).map((_, j) => subjects.reduce((sum, subject) => sum + (subject.x[j] ?? 0), 0) / subjects.length);
  return subjects.map((subject) => ({ ...subject, x: subject.x.map((value, j) => value - (means[j] ?? 0)) }));
}

// Below this share of its second moment, a covariate's information is rounding: the events' order is separated by it.
const MIN_INFORMATION_SHARE = 1e-8;

/** Whether each covariate keeps information at β, i.e. the likelihood is not still rising as β runs off to infinity. */
function informative(grouped: readonly CoxSubject[][][], beta: readonly number[], ties: Ties): boolean {
  const { information, moments } = curvatureAt(grouped, beta, ties);
  return moments.every((moment, j) => (information[j]?.[j] ?? 0) > MIN_INFORMATION_SHARE * moment);
}

/** The maximum partial likelihood fit from β = 0; #NUM! when it does not settle or a covariate separates the events. */
export function fitCox(subjects: readonly CoxSubject[], ties: Ties): Read<CoxFit> {
  const grouped = strata(centred(subjects));
  const start = (subjects[0]?.x ?? []).map(() => 0);
  const maximum = maximise({ at: (beta) => curvatureAt(grouped, beta, ties) }, start);
  if (isSpreadsheetErrorValue(maximum)) return maximum;
  if (!informative(grouped, maximum.theta, ties)) return NUM_ERROR;
  return {
    coefficients: maximum.theta,
    covariance: maximum.covariance,
    logLikelihood: maximum.value,
    nullLogLikelihood: curvatureAt(grouped, start, ties).value,
  };
}

// The likelihood-ratio statistic is twice the gain in log-likelihood.
const DEVIANCE_PER_LOG_LIKELIHOOD = 2;

const HEADER = ["coef", "exp(coef)", "std err", "z", "P>|z|", "[0.025", "0.975]"];

const exponential = (cell: CellValue): CellValue => (typeof cell === "number" ? finiteOrDivZero(Math.exp(cell)) : cell);
const finiteCell = (cell: CellValue): CellValue => (typeof cell === "number" ? finiteOrDivZero(cell) : cell);

/** One covariate's row: coefficient, hazard ratio, error, z, p and the interval for the ratio. */
function coxRow(name: CellValue, coefficient: number, error: number, exponent: number): CellValue[] {
  // The log bounds stay numbers until exponentiated: a log bound past the doubles can still be a ratio of 0.
  const [, , se, z, p, lower, upper] = rowInColumnUnits(testedRow(name, coefficient, error, { df: null }), exponent);
  const inUnits = timesPowerOfTwo(coefficient, -exponent);
  return [name, inUnits, finiteOrDivZero(Math.exp(inUnits)), finiteCell(se ?? ""), z ?? "", p ?? "", exponential(lower ?? ""), exponential(upper ?? "")];
}

/** COXPH: the covariates' rows under a header, then the likelihood rows; a fit over covariates divided by 2^exponents
 *  answers its coefficients in the covariates' own units. */
export function coxSummary(
  fit: CoxFit,
  subjects: readonly CoxSubject[],
  names: readonly CellValue[],
  yName: CellValue,
  exponents: readonly number[],
): CellValue[][] {
  const blank = HEADER.slice(1).map(() => "");
  const ratio = DEVIANCE_PER_LOG_LIKELIHOOD * (fit.logLikelihood - fit.nullLogLikelihood);
  const rows: [string, number][] = [
    ["Log partial likelihood", fit.logLikelihood],
    ["LL-Null", fit.nullLogLikelihood],
    ["LR chi2", ratio],
    ["LR p-value", chiSquareUpper(ratio, fit.coefficients.length)],
    ["No. Observations", subjects.length],
    ["No. Events", subjects.filter((subject) => subject.event).length],
  ];
  return [
    [yName, ...HEADER],
    ...names.map((name, j) => coxRow(name, fit.coefficients[j] ?? 0, Math.sqrt(fit.covariance[j]?.[j] ?? Number.NaN), exponents[j] ?? 0)),
    ...rows.map(([label, value]): CellValue[] => [label, finiteOrDivZero(value)].concat(blank)),
  ];
}

const linear = (fit: CoxFit, x: readonly number[]): number => x.reduce((sum, value, j) => sum + value * (fit.coefficients[j] ?? 0), 0);

/** The hazard ratio e^(x·β) at covariates x in their own units, β fitted over x / 2^exponents, as statsmodels'
 *  predict(pred_type="hr"): relative to x = 0. */
export const hazardRatio = (fit: CoxFit, x: readonly number[], exponents: readonly number[]): number => Math.exp(scaledLinear(x, fit.coefficients, exponents));

/** At each distinct event time, earliest first, the logarithm of Breslow's increment d / Σ_risk e^(x·β) to the
 *  baseline cumulative hazard. One stratum. */
function logIncrements(fit: CoxFit, subjects: readonly CoxSubject[]): { times: number[]; logs: number[] } {
  const risk = emptySums(0);
  const increments = timeGroups(subjects).flatMap((group) => {
    group.forEach((subject) => addSubject(risk, [], linear(fit, subject.x)));
    const events = group.filter((subject) => subject.event).length;
    return events > 0 ? [{ time: group[0]?.duration ?? 0, log: Math.log(events) - Math.log(risk.s0) - risk.scale }] : [];
  });
  const ordered = increments.toReversed();
  return { times: ordered.map(({ time }) => time), logs: ordered.map(({ log }) => log) };
}

/** H₀(t)·e^(x·β) at each event time for one point, H₀ as statsmodels' baseline_cumulative_hazard gives it: the
 *  increments summed over the event times before t. Each term is formed in logarithms so that none overflows. */
function pointHazards(logs: readonly number[], pointLinear: number): number[] {
  const running = { total: 0 };
  return logs.map((log) => {
    const before = running.total;
    running.total += Math.exp(log + pointLinear);
    return before;
  });
}

/** Each point's survival exp(−H₀(t)·e^(x·β)) at each event time, a row per time; the points in their own units. */
export function survivalCurves(
  fit: CoxFit,
  subjects: readonly CoxSubject[],
  points: readonly (readonly number[])[],
  exponents: readonly number[],
): { times: number[]; rows: number[][] } {
  const { times, logs } = logIncrements(fit, subjects);
  const curves = points.map((point) => pointHazards(logs, scaledLinear(point, fit.coefficients, exponents)).map((hazard) => Math.exp(-hazard)));
  return { times, rows: times.map((_, k) => curves.map((curve) => curve[k] ?? Number.NaN)) };
}
