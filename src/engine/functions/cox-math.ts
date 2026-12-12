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
import { finiteOrDivZero, testedRow } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

export const TIES = ["breslow", "efron"] as const;
export type Ties = (typeof TIES)[number];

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

/** Running sums over a set of subjects: Σw, Σw·x and Σw·x·xᵀ, w = e^η. */
interface Sums {
  s0: number;
  s1: number[];
  s2: Matrix;
}

const emptySums = (size: number): Sums => ({
  s0: 0,
  s1: Array.from({ length: size }, () => 0),
  s2: Array.from({ length: size }, () => Array.from({ length: size }, () => 0)),
});

function addSubject(sums: Sums, x: readonly number[], weight: number): void {
  sums.s0 += weight;
  x.forEach((value, j) => {
    sums.s1[j] = (sums.s1[j] ?? 0) + weight * value;
    const row = sums.s2[j];
    if (row) x.forEach((other, h) => (row[h] = (row[h] ?? 0) + weight * value * other));
  });
}

/** The sums of the risk set less a share of the tied events' sums (Efron's k/d). */
const lessShare = (risk: Sums, tied: Sums, share: number): Sums => ({
  s0: risk.s0 - share * tied.s0,
  s1: risk.s1.map((value, j) => value - share * (tied.s1[j] ?? 0)),
  s2: risk.s2.map((row, j) => row.map((value, h) => value - share * (tied.s2[j]?.[h] ?? 0))),
});

/** The curvature, with the uncentred second moments S2/S0 the information is the variance part of. */
interface CoxCurvature extends Curvature {
  moments: number[];
}

/** One denominator's share: −log S0 in the value, −S1/S0 in the gradient, S2/S0 − S1S1ᵀ/S0² in the information. */
function subtractDenominator(state: CoxCurvature, sums: Sums): void {
  state.value -= Math.log(sums.s0);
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

/** One stratum's share of the log partial likelihood, its gradient and information, at linear predictors η − top. */
function addStratum(state: CoxCurvature, groups: readonly CoxSubject[][], beta: readonly number[], top: number, ties: Ties): void {
  const size = beta.length;
  const risk = emptySums(size);
  const weightOf = (subject: CoxSubject): number => Math.exp(eta(subject, beta) - top);
  groups.forEach((group) => {
    group.forEach((subject) => addSubject(risk, subject.x, weightOf(subject)));
    const events = group.filter((subject) => subject.event);
    if (events.length === 0) return;
    const tied = emptySums(size);
    events.forEach((subject) => {
      addSubject(tied, subject.x, weightOf(subject));
      state.value += eta(subject, beta) - top;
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
  grouped.forEach((groups) => {
    const top = groups.flat().reduce((highest, subject) => Math.max(highest, eta(subject, beta)), -Infinity);
    addStratum(state, groups, beta, top, ties);
  });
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

/** One covariate's row: coefficient, hazard ratio, error, z, p and the interval for the ratio. */
function coxRow(name: CellValue, coefficient: number, error: number): CellValue[] {
  const [, , se, z, p, lower, upper] = testedRow(name, coefficient, error, { df: null });
  return [name, coefficient, finiteOrDivZero(Math.exp(coefficient)), se ?? "", z ?? "", p ?? "", exponential(lower ?? ""), exponential(upper ?? "")];
}

/** COXPH: the covariates' rows under a header, then the likelihood rows. */
export function coxSummary(fit: CoxFit, subjects: readonly CoxSubject[], names: readonly CellValue[], yName: CellValue): CellValue[][] {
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
    ...names.map((name, j) => coxRow(name, fit.coefficients[j] ?? 0, Math.sqrt(fit.covariance[j]?.[j] ?? Number.NaN))),
    ...rows.map(([label, value]): CellValue[] => [label, finiteOrDivZero(value)].concat(blank)),
  ];
}

const linear = (fit: CoxFit, x: readonly number[]): number => x.reduce((sum, value, j) => sum + value * (fit.coefficients[j] ?? 0), 0);

/** The hazard ratio e^(x·β) at covariates x, as statsmodels' predict(pred_type="hr"): relative to x = 0. */
export const hazardRatio = (fit: CoxFit, x: readonly number[]): number => Math.exp(linear(fit, x));

/** The baseline cumulative hazard scaled by e^top, at each distinct event time, earliest first, as statsmodels'
 *  baseline_cumulative_hazard gives it: Breslow's increments d / Σ_risk e^(x·β), summed over the earlier event
 *  times (statsmodels reports the value just before each time). One stratum. */
function scaledHazard(fit: CoxFit, subjects: readonly CoxSubject[], top: number): { times: number[]; hazards: number[] } {
  const risk = { s0: 0 };
  const increments = timeGroups(subjects).flatMap((group) => {
    group.forEach((subject) => (risk.s0 += Math.exp(linear(fit, subject.x) - top)));
    const events = group.filter((subject) => subject.event).length;
    return events > 0 ? [{ time: group[0]?.duration ?? 0, increment: events / risk.s0 }] : [];
  });
  const ordered = increments.toReversed();
  const running = { total: 0 };
  const hazards = ordered.map(({ increment }) => {
    const before = running.total;
    running.total += increment;
    return before;
  });
  return { times: ordered.map(({ time }) => time), hazards };
}

/** Each point's survival exp(−H₀(t)·e^(x·β)) at each event time, a row per time; the linear predictors are taken
 *  relative to the subjects' highest so that e^(x·β) does not overflow. */
export function survivalCurves(fit: CoxFit, subjects: readonly CoxSubject[], points: readonly (readonly number[])[]): { times: number[]; rows: number[][] } {
  const top = subjects.reduce((highest, subject) => Math.max(highest, linear(fit, subject.x)), -Infinity);
  const { times, hazards } = scaledHazard(fit, subjects, top);
  const scaledRatios = points.map((point) => Math.exp(linear(fit, point) - top));
  return { times, rows: hazards.map((hazard) => scaledRatios.map((ratio) => Math.exp(-hazard * ratio))) };
}
