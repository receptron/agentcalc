/**
 * Conjugate posteriors and their equal-tailed credible intervals: a binomial count under a beta prior,
 * a Poisson count under a gamma prior, and normal data under a normal-inverse-gamma prior (its mean's
 * marginal a Student t). Each answers the posterior's parameters, its mean and the interval's ends, in
 * a row. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import { cappedStudentCritical, isCappedStudentCriticalPastCap, subnormalStudentCritical } from "./distribution-math";
import { betaQuantile, betaUpperQuantile, gammaQuantile } from "./distribution-families-math";
import { farPosteriorReach, logPosteriorScale } from "./normal-posterior-far-reach-math";
import { normalPosteriorReach, scaledPosteriorReach } from "./normal-posterior-reach-math";
import { subnormalFreedomLogCritical } from "./small-level-critical-math";
import { updatedMean, updatedShift } from "./normal-posterior-update-math";
import type { Read } from "./table-args";

const HALF = 0.5;

export interface NormalPrior {
  mean: number;
  kappa: number;
  alpha: number;
  beta: number;
}

/** The prior the normal update uses when none is given: the reference limit (κ0 = 0, α0 = −½, β0 = 0), whose interval for the mean is the t interval. */
export const REFERENCE_NORMAL_PRIOR: NormalPrior = { mean: 0, kappa: 0, alpha: -HALF, beta: 0 };

export const isCount = (value: number): boolean => Number.isInteger(value) && value >= 0;
const isLevel = (level: number): boolean => level > 0 && level < 1;
const tailOf = (level: number): number => (1 - level) / 2;

/** Beta(a + successes, b + failures)'s two shapes. The failures are counted before the prior is added: past 2^53 a
 *  prior added to the trials first can round away, leaving the failures' shape wrong. */
export const betaShapes = (successes: number, trials: number, [priorA, priorB]: readonly [number, number]): [number, number] => [
  priorA + successes,
  priorB + (trials - successes),
];

/** Beta(a + successes, b + failures): a, b, the mean, and the interval's ends at `level`. */
export function betaPosterior(successes: number, trials: number, prior: [number, number], level: number): Read<number[]> {
  const [priorA, priorB] = prior;
  if (!isCount(successes) || !isCount(trials) || successes > trials || !(priorA > 0 && priorB > 0) || !isLevel(level)) return NUM_ERROR;
  const [a, b] = betaShapes(successes, trials, prior);
  const tail = tailOf(level);
  return [a, b, a / (a + b), betaQuantile(tail, a, b), betaUpperQuantile(tail, a, b)];
}

/** Gamma(shape + count, rate + exposure): shape, rate, the mean, and the interval's ends at `level`. A rate of 0 is the flat prior. */
export function gammaPosterior(count: number, exposure: number, prior: [number, number], level: number): Read<number[]> {
  const [priorShape, priorRate] = prior;
  if (!isCount(count) || !(exposure >= 0) || !(priorShape > 0 && priorRate >= 0) || !isLevel(level)) return NUM_ERROR;
  const [shape, rate] = [priorShape + count, priorRate + exposure];
  if (!(rate > 0) || !Number.isFinite(rate)) return NUM_ERROR;
  const tail = tailOf(level);
  return [shape, rate, shape / rate, gammaQuantile(tail, shape, 1 / rate), gammaQuantile(1 - tail, shape, 1 / rate)];
}

interface Summary {
  count: number;
  mean: number;
  squares: number;
}

function summarized(data: number[]): Summary {
  if (data.length === 0) return { count: 0, mean: 0, squares: 0 };
  const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
  return { count: data.length, mean, squares: data.reduce((sum, value) => sum + (value - mean) ** 2, 0) };
}

/** The normal-inverse-gamma update: μn, κn, αn, βn. */
function updated(prior: NormalPrior, { count, mean, squares }: Summary): NormalPrior {
  const kappa = prior.kappa + count;
  const terms = { priorMean: prior.mean, priorKappa: prior.kappa, count, dataMean: mean, kappa };
  const beta = prior.beta + squares / 2 + updatedShift(terms);
  return { mean: updatedMean(terms), kappa, alpha: prior.alpha + count / 2, beta };
}

/** The interval's half-width at `level`, its t critical value at 2αn degrees of freedom. */
function posteriorReach(level: number, posterior: NormalPrior): number {
  const df = 2 * posterior.alpha;
  const logTinyFreedom = subnormalFreedomLogCritical(level, df);
  if (logTinyFreedom !== null) return Math.exp(logTinyFreedom + logPosteriorScale(posterior));
  const at = { level, searchPastCap: () => isCappedStudentCriticalPastCap(level, df) };
  const far = farPosteriorReach(at, posterior);
  if (far !== null) return far;
  const subnormal = subnormalStudentCritical(level, df);
  return subnormal === null ? normalPosteriorReach(cappedStudentCritical(level, df), posterior) : scaledPosteriorReach(subnormal, posterior);
}

/** μn, κn, αn, βn, and the interval for the mean at `level` from its Student t marginal (2αn degrees of freedom); #DIV/0! when the
 *  posterior is improper. No data leaves the prior as it is. */
export function normalPosterior(data: number[], prior: NormalPrior, level: number): Read<number[]> {
  if (!isLevel(level)) return NUM_ERROR;
  const posterior = updated(prior, summarized(data));
  const { mean, kappa, alpha, beta } = posterior;
  if (!(kappa > 0 && alpha > 0 && beta > 0)) return DIV_ZERO_ERROR;
  const reach = posteriorReach(level, posterior);
  return Number.isFinite(reach) ? [mean, kappa, alpha, beta, mean - reach, mean + reach] : NUM_ERROR;
}
