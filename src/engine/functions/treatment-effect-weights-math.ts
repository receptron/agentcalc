/**
 * The weights statsmodels' TreatmentEffect puts on each observation, from its own arm only, with their derivatives in
 * the propensity p, which the sandwich's Jacobian needs. An observation's propensity comes as p and its complement
 * q = 1 − p, each taken from its own side of the logistic, so that a p rounding to 1 leaves a treated row's weight and
 * a control's q its own value: an expression of both arms would multiply the other arm's infinite weight by 0.
 */

export const METHODS = ["aipw", "ipw", "ra", "ipwra"] as const;
export type Method = (typeof METHODS)[number];
export const PARTS = ["ate", "att", "atc"] as const;
export type Part = (typeof PARTS)[number];

/** A weight and its derivative in the propensity p. */
export type Weighted = readonly [weight: number, slope: number];

/** A propensity p and its complement q, each computed from its own side of the logistic. */
export interface Propensity {
  p: number;
  q: number;
}

const UNWEIGHTED: Weighted = [1, 0];

/** A treated row's inverse-probability weight: 1/p, times p for the ATT and q for the ATC. */
const TREATED_WEIGHT: Record<Part, (at: Propensity) => Weighted> = {
  ate: ({ p }) => [1 / p, -1 / p ** 2],
  att: () => UNWEIGHTED,
  atc: ({ p, q }) => [q / p, -1 / p ** 2],
};

/** A control's: 1/q, times p for the ATT and q for the ATC. */
const CONTROL_WEIGHT: Record<Part, (at: Propensity) => Weighted> = {
  ate: ({ q }) => [1 / q, 1 / q ** 2],
  att: ({ p, q }) => [p / q, 1 / q ** 2],
  atc: () => UNWEIGHTED,
};

/** The weight IPW averages a row's y with, and IPWRA fits its arm's regression with: the inverse probability of the
 *  row's own arm, times the part's population share. */
export const inverseWeight = (part: Part, treated: boolean, at: Propensity): Weighted => (treated ? TREATED_WEIGHT : CONTROL_WEIGHT)[part](at);

/** The weight a row's arm regression gives it: IPWRA's inverse weight, or 1 for RA and AIPW. */
export const armWeight = (method: Method, part: Part, treated: boolean, at: Propensity): Weighted =>
  method === "ipwra" ? inverseWeight(part, treated, at) : UNWEIGHTED;

/** Each row's share of the population RA and IPWRA average over: 1 for the ATE, the treated (or the controls) each
 *  weighted by the inverse of their proportion. */
export function populationShares(part: Part, treatments: readonly number[]): number[] {
  if (part === "ate") return treatments.map(() => 1);
  const inPart = treatments.map((t) => (part === "att" ? t : 1 - t));
  const proportion = inPart.reduce((sum, value) => sum + value, 0) / treatments.length;
  return inPart.map((value) => value / proportion);
}
