/**
 * The GARCH fit: arch's starting values, then BFGS over free reals that map onto arch's constraints (ω > 0,
 * each α and β ≥ 0 with α + β < 1, 2.05 < ν < 500), and arch's default "robust" covariance of the estimates.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { garchLogLikelihood, garchPointLikelihoods, garchVariances, parameterCount, type GarchData, type GarchSpec } from "./garch-math";
import type { Matrix } from "./matrix-math";
import { minimizeBfgs } from "./quasi-newton-math";
import { sandwichCovariance } from "./sandwich-covariance-math";

export interface GarchFit {
  params: number[];
  logLikelihood: number;
  /** The covariance of the estimates, null when the Hessian is singular. */
  covariance: Matrix | null;
}

// arch's bounds on the Student-t degrees of freedom.
const LEAST_FREEDOM = 2.05;
const MOST_FREEDOM = 500;
// arch's grid of starting α and α + β, and the degrees of freedom it starts from for a light-tailed series.
const START_ALPHAS = [0.01, 0.05, 0.1, 0.2];
const START_PERSISTENCES = [0.5, 0.7, 0.9, 0.98];
const START_FREEDOM = 12;
const LEAST_START_FREEDOM = 4;
const HEAVY_KURTOSIS = 3.75;
// The most work a search may do, counted as points × (p + q + 1) per likelihood evaluation; past it the
// objective is NaN and the search stops unconverged.
const WORK_BUDGET = 2e9;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const logistic = (value: number): number => 1 / (1 + Math.exp(-value));
const isStudent = (spec: GarchSpec): boolean => spec.distribution === "t";

/** Free reals to parameters: ω = eʷ, the α and β a share each of a whole that keeps a share for itself, ν logistic within its bounds. */
export function constrained(spec: GarchSpec, free: readonly number[]): number[] {
  const weights = free.slice(2, 2 + spec.p + spec.q);
  const top = Math.max(0, ...weights);
  const exponentials = weights.map((value) => Math.exp(value - top));
  const whole = Math.exp(-top) + sum(exponentials);
  const freedom = isStudent(spec) ? [LEAST_FREEDOM + (MOST_FREEDOM - LEAST_FREEDOM) * logistic(free[free.length - 1] ?? 0)] : [];
  return [free[0] ?? 0, Math.exp(free[1] ?? 0), ...exponentials.map((value) => value / whole), ...freedom];
}

/** Parameters to free reals, constrained's inverse. */
export function unconstrained(spec: GarchSpec, params: readonly number[]): number[] {
  const weights = params.slice(2, 2 + spec.p + spec.q);
  const rest = 1 - sum(weights);
  const share = isStudent(spec) ? ((params[params.length - 1] ?? 0) - LEAST_FREEDOM) / (MOST_FREEDOM - LEAST_FREEDOM) : 0;
  const freedom = isStudent(spec) ? [Math.log(share / (1 - share))] : [];
  return [params[0] ?? 0, Math.log(params[1] ?? 0), ...weights.map((value) => Math.log(value / rest)), ...freedom];
}

/** One of arch's grid points: ω = (1 − persistence)·target, α = alpha / p each, β = (persistence − alpha) / q each. */
function gridPoint(spec: GarchSpec, centre: number, target: number, alpha: number, persistence: number): number[] {
  const alphas = Array.from({ length: spec.p }, () => alpha / spec.p);
  const betas = Array.from({ length: spec.q }, () => (persistence - alpha) / spec.q);
  return [centre, (1 - persistence) * target, ...alphas, ...betas];
}

/** arch's starting degrees of freedom from the kurtosis of the residuals standardised at the starting variances. */
function startFreedom(spec: GarchSpec, data: GarchData, start: readonly number[]): number {
  const variances = garchVariances({ ...spec, distribution: "normal" }, data, start);
  const standardised = data.returns.map((value, t) => (value - (start[0] ?? 0)) / Math.sqrt(variances[t] ?? 1));
  const centre = sum(standardised) / standardised.length;
  const moment = (power: number): number => sum(standardised.map((value) => (value - centre) ** power)) / standardised.length;
  const kurtosis = moment(4) / moment(2) ** 2;
  const freedom = kurtosis > HEAVY_KURTOSIS ? (4 * kurtosis - 6) / (kurtosis - 3) : START_FREEDOM;
  return Math.min(Math.max(freedom, LEAST_START_FREEDOM), MOST_FREEDOM - 1);
}

/** arch's starting values: the grid point with the highest normal likelihood, the mean the returns' mean. */
export function startParams(spec: GarchSpec, data: GarchData): number[] {
  const centre = sum(data.returns) / data.returns.length;
  const target = sum(data.returns.map((value) => (value - centre) ** 2)) / data.returns.length;
  const normal: GarchSpec = { ...spec, distribution: "normal" };
  const grid = START_ALPHAS.flatMap((alpha) => START_PERSISTENCES.map((persistence) => gridPoint(spec, centre, target, alpha, persistence)));
  const scored = grid.map((point) => ({ point, value: garchLogLikelihood(normal, data, point) }));
  const best = scored.reduce((top, next) => (next.value > top.value ? next : top)).point;
  return isStudent(spec) ? [...best, startFreedom(spec, data, best)] : best;
}

/** The negative log-likelihood over free reals, within WORK_BUDGET; the total, not the mean, so the search
 *  converges as tightly near a boundary optimum as arch's SLSQP does. */
function objectiveOf(spec: GarchSpec, data: GarchData): (free: readonly number[]) => number {
  const perEvaluation = data.returns.length * (spec.p + spec.q + 1);
  const spent = { work: 0 };
  return (free) => {
    spent.work += perEvaluation;
    if (spent.work > WORK_BUDGET) return Number.NaN;
    const value = -garchLogLikelihood(spec, data, constrained(spec, free));
    return Number.isFinite(value) ? value : Number.NaN;
  };
}

/** The maximum-likelihood fit; #NUM! when the search does not converge. */
export function fitGarch(spec: GarchSpec, data: GarchData, meter: WorkMeter = unmetered): GarchFit | SpreadsheetError {
  if (parameterCount(spec) > data.returns.length) return NUM_ERROR;
  const minimum = minimizeBfgs(objectiveOf(spec, data), unconstrained(spec, startParams(spec, data)), meter);
  if (!minimum.converged) return NUM_ERROR;
  const params = constrained(spec, minimum.point);
  return { params, logLikelihood: garchLogLikelihood(spec, data, params), covariance: garchCovariance(spec, data, params) };
}

/** arch's "robust" covariance at a parameter set. */
export const garchCovariance = (spec: GarchSpec, data: GarchData, params: readonly number[]): Matrix | null =>
  sandwichCovariance((at) => garchPointLikelihoods(spec, data, at), params);
