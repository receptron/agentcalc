/**
 * GLM's families, as statsmodels' `families`: each one's variance function, the links it takes (its
 * default first), where IRLS starts, the outcomes and means it allows, and each observation's
 * deviance and log-likelihood. Binomial outcomes are proportions of `weight` trials; every other
 * family has a weight of 1. Gaussian and Gamma estimate their scale; the rest have a scale of 1.
 */

import { binomialLogTerm, deviance as bd0, negativeBinomialLogTerm, poissonLogTerm } from "./binomialTerm";
import { negativeBinomialHalfDeviance } from "./nb-deviance-math";
import type { LinkName } from "./glm-links";
import { isCountOutcome } from "./poisson-math";
import { logGamma } from "./special-functions";
import type { Tails } from "./glm-tail-math";

export type FamilyName = "gaussian" | "binomial" | "poisson" | "gamma" | "negativebinomial";
export const FAMILY_NAMES: readonly FamilyName[] = ["gaussian", "binomial", "poisson", "gamma", "negativebinomial"];
// statsmodels' NegativeBinomial family's default alpha.
export const DEFAULT_ALPHA = 1;
// statsmodels starts IRLS halfway from each outcome to the outcomes' mean, the binomial halfway to even odds.
const START_SHARE = 0.5;
const EVEN_ODDS = 0.5;
const LOG_2PI = Math.log(2 * Math.PI);

export interface Family {
  links: readonly LinkName[];
  estimatesScale: boolean;
  variance: (mean: number) => number;
  validOutcomes: (ys: readonly number[], weights: readonly number[]) => boolean;
  validMean: (mean: number) => boolean;
  start: (y: number, average: number) => number;
  /** The observation's share of the deviance, twice its unit deviance times its weight; a binomial's from its tails
   *  where given. */
  deviance: (y: number, mean: number, weight: number, tails?: Tails) => number;
  logLikelihood: (y: number, mean: number, weight: number, scale: number, tails?: Tails) => number;
}

/** x ln(x / m) + m − x, 0 ln 0 read as 0. */
const halfDeviance = (x: number, m: number): number => (x === 0 ? m : bd0(x, m));
const positive = (mean: number): boolean => mean > 0 && Number.isFinite(mean);
const halfwayToAverage = (y: number, average: number): number => START_SHARE * y + START_SHARE * average;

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

const binomial: Family = {
  links: ["logit", "probit", "cloglog", "log", "identity"],
  estimatesScale: false,
  variance: (mean) => mean * (1 - mean),
  validOutcomes: (ys, weights) => ys.every((y, row) => y >= 0 && y <= 1 && (weights[row] ?? 0) > 0 && Number.isFinite(weights[row] ?? 0)),
  validMean: (mean) => mean > 0 && mean < 1,
  start: (y) => halfwayToAverage(y, EVEN_ODDS),
  deviance: (y, mean, weight, tails) =>
    2 * (halfDeviance(weight * y, weight * mean) + halfDeviance(weight * (tails?.observed ?? 1 - y), weight * (tails?.fitted ?? 1 - mean))),
  // ln C(n, ny) μ^(ny) (1 − μ)^(n − ny) by the saddle point: ln Γ of n would cancel away past a million trials.
  logLikelihood: (y, mean, weight, _scale, tails) =>
    binomialLogTerm(weight * y, weight, mean, tails?.fitted ?? 1 - mean, tails === undefined ? undefined : weight * tails.observed),
};

/** The negative binomial family with variance μ + αμ², α fixed. */
function negativeBinomial(alpha: number): Family {
  return {
    links: ["log", "identity"],
    estimatesScale: false,
    variance: (mean) => mean + alpha * mean * mean,
    validOutcomes: isCountOutcome,
    validMean: positive,
    start: halfwayToAverage,
    deviance: (y, mean) => 2 * negativeBinomialHalfDeviance(y, mean, alpha),
    logLikelihood: (y, mean) => (y > 0 && y < 1 ? fractionLogTerm(y, mean, alpha) : negativeBinomialLogTerm(y, mean, alpha)),
  };
}

/** The negative binomial's log mass at a fractional count below 1, from ln Γ directly: no Stirling remainder of y
 *  there, which cancels ½·ln y away near 0. */
function fractionLogTerm(y: number, mean: number, alpha: number): number {
  const size = 1 / alpha;
  return y * Math.log((alpha * mean) / (1 + alpha * mean)) - Math.log1p(alpha * mean) / alpha + logGamma(y + size) - logGamma(y + 1) - logGamma(size);
}

/** The family named, α the negative binomial's. */
export const familyOf = (name: FamilyName, alpha: number): Family =>
  name === "negativebinomial" ? negativeBinomial(alpha) : { gaussian, binomial, poisson, gamma }[name];
