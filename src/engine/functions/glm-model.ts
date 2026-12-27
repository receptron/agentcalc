/**
 * The model GLM fits for a family and link, shared by GLM and POISSON.REG so a Poisson fit is the same either way.
 */

import { familyOf, type FamilyName } from "./glm-families";
import { LINKS, type LinkName } from "./glm-links";
import type { GlmModel } from "./glm-math";
import { observedFor } from "./glm-observed-math";

/** The family and link as GLM fits them, α the negative binomial's. */
export const glmModel = (name: FamilyName, linkName: LinkName, alpha: number): GlmModel => ({
  family: familyOf(name, alpha),
  link: LINKS[linkName],
  mleScale: name === "gaussian" && linkName === "identity",
  observed: observedFor(name, linkName, alpha),
  concave: linkName === "identity" && (name === "binomial" || name === "poisson"),
  countRange: name === "poisson" && linkName === "log",
  ...(binomialLog(name, linkName) ? { fittedFailure: (eta: number) => -Math.expm1(eta) } : {}),
});

/** The binomial's log link, whose means near 1 keep their failure shares from the counts and from η. */
const binomialLog = (name: FamilyName, linkName: LinkName): boolean => name === "binomial" && linkName === "log";
