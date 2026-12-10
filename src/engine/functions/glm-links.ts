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
}

const logit: Link = {
  link: (mean) => Math.log(mean / (1 - mean)),
  mean: (eta) => (eta >= 0 ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta) / (1 + Math.exp(eta))),
  slope: (mean) => 1 / (mean * (1 - mean)),
};

const probit: Link = {
  link: normalQuantile,
  mean: normalCdf,
  slope: (mean) => 1 / normalDensity(normalQuantile(mean)),
};

const cloglog: Link = {
  link: (mean) => Math.log(-Math.log1p(-mean)),
  mean: (eta) => -Math.expm1(-Math.exp(eta)),
  slope: (mean) => -1 / ((1 - mean) * Math.log1p(-mean)),
};

export const LINKS: Record<LinkName, Link> = {
  identity: { link: (mean) => mean, mean: (eta) => eta, slope: () => 1 },
  log: { link: Math.log, mean: Math.exp, slope: (mean) => 1 / mean },
  inverse: { link: (mean) => 1 / mean, mean: (eta) => 1 / eta, slope: (mean) => -1 / (mean * mean) },
  logit,
  probit,
  cloglog,
};
