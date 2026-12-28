/**
 * The model GLM fits for a family and link, shared by GLM and POISSON.REG so a Poisson fit is the same either way.
 */

import { familyOf, type FamilyName } from "./glm-families";
import { LINKS, type LinkName, type ShareTerms } from "./glm-links";
import type { GlmModel } from "./glm-math";
import { observedFor } from "./glm-observed-math";
import type { SlopeFactors } from "./glm-exact-score-math";

/** The family and link as GLM fits them, α the negative binomial's. */
export const glmModel = (name: FamilyName, linkName: LinkName, alpha: number): GlmModel => ({
  family: familyOf(name, alpha),
  link: LINKS[linkName],
  mleScale: name === "gaussian" && linkName === "identity",
  observed: observedFor(name, linkName, alpha),
  concave: linkName === "identity" && (name === "binomial" || name === "poisson"),
  countRange: name === "poisson" && linkName === "log",
  ...(binomialLog(name, linkName) ? { fittedFailure: (eta: number) => -Math.expm1(eta) } : {}),
  ...binomialShareTerms(name, linkName),
  ...(name === "gaussian" ? gaussianSlopeFactors(linkName) : {}),
});

/** The binomial's log link, whose means near 1 keep their failure shares from the counts and from η. */
const binomialLog = (name: FamilyName, linkName: LinkName): boolean => name === "binomial" && linkName === "log";

/** A binomial share link's derivatives from η, whose V(μ) is μ(1 − μ). */
function binomialShareTerms(name: FamilyName, linkName: LinkName): { shareTerms?: (eta: number) => ShareTerms } {
  const shareTerms = LINKS[linkName].shareTerms;
  return name === "binomial" && shareTerms !== undefined ? { shareTerms } : {};
}

const GAUSSIAN_SLOPE_FACTORS: Partial<Record<LinkName, SlopeFactors>> = { log: (mean) => [mean], inverse: (mean) => [-mean, mean] };

/** A Gaussian log or inverse fit's dμ/dη as factors: μ, and −μ·μ. */
function gaussianSlopeFactors(linkName: LinkName): { slopeFactors?: SlopeFactors } {
  const slopeFactors = GAUSSIAN_SLOPE_FACTORS[linkName];
  return slopeFactors === undefined ? {} : { slopeFactors };
}
