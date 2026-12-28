/**
 * GLM's link functions, as statsmodels' `families.links`: each maps the mean μ to the linear
 * predictor η, back again, and gives dη/dμ, which IRLS weights and steps by. `inverse` is
 * statsmodels' InversePower (η = 1/μ).
 */

import { normalCdf, normalDensity, normalQuantile } from "./distribution-math";

export type LinkName = "identity" | "log" | "inverse" | "logit" | "probit" | "cloglog";
export const LINK_NAMES: readonly LinkName[] = ["identity", "log", "inverse", "logit", "probit", "cloglog"];

export interface Link {
  /** η = g(μ). */
  link: (mean: number) => number;
  /** μ = g⁻¹(η). */
  mean: (eta: number) => number;
  /** g′(μ) = dη/dμ. */
  slope: (mean: number) => number;
  /** η is in y's units (identity) or their inverse, rather than dimensionless. */
  carriesUnits: boolean;
  /** μ = 0 at a finite η (identity), so a mean far below its outcome is a value rather than an escape toward it. */
  reachesZeroMean: boolean;
  /** 1 − μ formed from η without subtracting from 1, for a share's link: near μ = 1 the rounded μ fixes η only to
   *  ε/(1 − μ), which IRLS's step would otherwise read as a move. */
  upperTail?: (eta: number) => number;
  /** A share's dμ/dη and dμ/dη/(μ(1 − μ)) from η, with 1 − μ its upper tail, which the rounded mean would lose. */
  shareTerms?: (eta: number) => ShareTerms;
}

/** A share link's derivatives at η: the binomial's Fisher base is their product and its score's g′(μ) the first's
 *  reciprocal. */
export interface ShareTerms {
  meanSlope: number;
  scorePerTrial: number;
}

const logitMean = (eta: number): number => (eta >= 0 ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta) / (1 + Math.exp(eta)));
const logitUpperTail = (eta: number): number => (eta >= 0 ? Math.exp(-eta) / (1 + Math.exp(-eta)) : 1 / (1 + Math.exp(eta)));

const logit: Link = {
  link: (mean) => Math.log(mean / (1 - mean)),
  mean: logitMean,
  slope: (mean) => 1 / (mean * (1 - mean)),
  carriesUnits: false,
  reachesZeroMean: false,
  upperTail: logitUpperTail,
  shareTerms: (eta) => ({ meanSlope: logitMean(eta) * logitUpperTail(eta), scorePerTrial: 1 }),
};

const probit: Link = {
  link: normalQuantile,
  mean: normalCdf,
  slope: (mean) => 1 / normalDensity(normalQuantile(mean)),
  carriesUnits: false,
  reachesZeroMean: false,
  upperTail: (eta) => normalCdf(-eta),
  shareTerms: (eta) => {
    const density = normalDensity(eta);
    return { meanSlope: density, scorePerTrial: density / (normalCdf(eta) * normalCdf(-eta)) };
  },
};

const cloglog: Link = {
  link: (mean) => Math.log(-Math.log1p(-mean)),
  mean: (eta) => -Math.expm1(-Math.exp(eta)),
  slope: (mean) => -1 / ((1 - mean) * Math.log1p(-mean)),
  carriesUnits: false,
  reachesZeroMean: false,
  upperTail: (eta) => Math.exp(-Math.exp(eta)),
  shareTerms: (eta) => {
    const rate = Math.exp(eta);
    return { meanSlope: rate * Math.exp(-rate), scorePerTrial: rate / -Math.expm1(-rate) };
  },
};

export const LINKS: Record<LinkName, Link> = {
  identity: { link: (mean) => mean, mean: (eta) => eta, slope: () => 1, carriesUnits: true, reachesZeroMean: true },
  log: { link: Math.log, mean: Math.exp, slope: (mean) => 1 / mean, carriesUnits: false, reachesZeroMean: false },
  inverse: { link: (mean) => 1 / mean, mean: (eta) => 1 / eta, slope: (mean) => -1 / (mean * mean), carriesUnits: true, reachesZeroMean: false },
  logit,
  probit,
  cloglog,
};
