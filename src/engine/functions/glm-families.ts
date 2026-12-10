/**
 * GLM's families, as statsmodels' `families`: each one's variance function, the links it takes (its
 * default first), where IRLS starts, the outcomes and means it allows, and each observation's
 * deviance and log-likelihood. Binomial outcomes are proportions of `weight` trials; every other
 * family has a weight of 1. Gaussian and Gamma estimate their scale; the rest have a scale of 1.
 */

import { deviance as bd0, poissonLogTerm } from "./binomialTerm";
import type { LinkName } from "./glm-links";
import { isCountOutcome } from "./poisson-math";
import { logGamma } from "./special-functions";

export type FamilyName = "gaussian" | "binomial" | "poisson" | "gamma" | "negativebinomial";
export const FAMILY_NAMES: readonly FamilyName[] = ["gaussian", "binomial", "poisson", "gamma", "negativebinomial"];
// statsmodels' NegativeBinomial family's default alpha.
export const DEFAULT_ALPHA = 1;
// statsmodels starts most families at the mean of each outcome and the outcomes' mean.
const START_SHARE = 0.5;
const LOG_2PI = Math.log(2 * Math.PI);

export interface Family {
  links: readonly LinkName[];
  estimatesScale: boolean;
  variance: (mean: number) => number;
  validOutcomes: (ys: readonly number[], weights: readonly number[]) => boolean;
  validMean: (mean: number) => boolean;
  start: (y: number, weight: number, average: number) => number;
  /** The observation's share of the deviance, twice its unit deviance times its weight. */
  deviance: (y: number, mean: number, weight: number) => number;
  logLikelihood: (y: number, mean: number, weight: number, scale: number) => number;
}

/** x ln(x / m) + m − x, 0 ln 0 read as 0. */
const halfDeviance = (x: number, m: number): number => (x === 0 ? m : bd0(x, m));
const positive = (mean: number): boolean => mean > 0 && Number.isFinite(mean);
const halfwayToAverage = (y: number, _weight: number, average: number): number => START_SHARE * y + START_SHARE * average;

const gaussian: Family = {
  links: ["identity", "log", "inverse"],
  estimatesScale: true,
  variance: () => 1,
  validOutcomes: (ys) => ys.every(Number.isFinite),
  validMean: Number.isFinite,
  start: halfwayToAverage,
  deviance: (y, mean) => (y - mean) ** 2,
  logLikelihood: (y, mean, _weight, scale) => -0.5 * ((y - mean) ** 2 / scale + LOG_2PI + Math.log(scale)),
};

const poisson: Family = {
  links: ["log", "identity"],
  estimatesScale: false,
  variance: (mean) => mean,
  validOutcomes: isCountOutcome,
  validMean: positive,
  start: halfwayToAverage,
  deviance: (y, mean) => 2 * halfDeviance(y, mean),
  logLikelihood: (y, mean) => poissonLogTerm(y, mean),
};

/** ln of the Gamma density at y with mean μ and shape 1/φ. */
function gammaLogDensity(y: number, mean: number, scale: number): number {
  const shape = 1 / scale;
  return shape * Math.log((shape * y) / mean) - (shape * y) / mean - Math.log(y) - logGamma(shape);
}

const gamma: Family = {
  links: ["inverse", "log", "identity"],
  estimatesScale: true,
  variance: (mean) => mean * mean,
  validOutcomes: (ys) => ys.every((y) => positive(y)),
  validMean: positive,
  start: halfwayToAverage,
  deviance: (y, mean) => 2 * ((y - mean) / mean - Math.log(y / mean)),
  logLikelihood: (y, mean, _weight, scale) => gammaLogDensity(y, mean, scale),
};

/** The binomial log-likelihood of a share y of n trials at probability μ, ln C(n, ny) included. */
function binomialLogLikelihood(y: number, mean: number, trials: number): number {
  const [successes, failures] = [trials * y, trials * (1 - y)];
  const choose = logGamma(trials + 1) - logGamma(successes + 1) - logGamma(failures + 1);
  return choose + (successes === 0 ? 0 : successes * Math.log(mean)) + (failures === 0 ? 0 : failures * Math.log1p(-mean));
}

const binomial: Family = {
  links: ["logit", "probit", "cloglog", "log", "identity"],
  estimatesScale: false,
  variance: (mean) => mean * (1 - mean),
  validOutcomes: (ys, weights) => ys.every((y, row) => y >= 0 && y <= 1 && (weights[row] ?? 0) > 0 && Number.isFinite(weights[row] ?? 0)),
  validMean: (mean) => mean > 0 && mean < 1,
  start: (y, weight) => (weight * y + START_SHARE) / (weight + 1),
  deviance: (y, mean, weight) => 2 * (halfDeviance(weight * y, weight * mean) + halfDeviance(weight * (1 - y), weight * (1 - mean))),
  logLikelihood: (y, mean, weight) => binomialLogLikelihood(y, mean, weight),
};

/** The negative binomial family with variance μ + αμ², α fixed. */
export function negativeBinomial(alpha: number): Family {
  const size = 1 / alpha;
  return {
    links: ["log", "identity"],
    estimatesScale: false,
    variance: (mean) => mean + alpha * mean * mean,
    validOutcomes: isCountOutcome,
    validMean: positive,
    start: halfwayToAverage,
    deviance: (y, mean) => 2 * ((y === 0 ? 0 : y * Math.log(y / mean)) - (y + size) * Math.log((1 + alpha * y) / (1 + alpha * mean))),
    logLikelihood: (y, mean) =>
      y * Math.log((alpha * mean) / (1 + alpha * mean)) - Math.log1p(alpha * mean) / alpha + logGamma(y + size) - logGamma(y + 1) - logGamma(size),
  };
}

/** The family named, α the negative binomial's. */
export const familyOf = (name: FamilyName, alpha: number): Family =>
  name === "negativebinomial" ? negativeBinomial(alpha) : { gaussian, binomial, poisson, gamma }[name];
