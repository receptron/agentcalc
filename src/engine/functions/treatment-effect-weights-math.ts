/**
 * The weights statsmodels' TreatmentEffect puts on each observation, as functions of its treatment t (0 or 1) and
 * propensity p, each with its derivative in p, which the sandwich's Jacobian needs: IPW's inverse-probability weight
 * times the part's population share, IPWRA's arm-regression weights, and the share of the population RA and IPWRA
 * average their predictions over.
 */

export const METHODS = ["aipw", "ipw", "ra", "ipwra"] as const;
export type Method = (typeof METHODS)[number];
export const PARTS = ["ate", "att", "atc"] as const;
export type Part = (typeof PARTS)[number];

/** A weight and its derivative in the propensity. */
export type Weighted = readonly [weight: number, slope: number];

/** IPW's weight: 1/p for a treated row and 1/(1 − p) for a control, times p for the ATT and 1 − p for the ATC. */
export const IPW_WEIGHT: Record<Part, (t: number, p: number) => Weighted> = {
  ate: (t, p) => [t / p + (1 - t) / (1 - p), -t / p ** 2 + (1 - t) / (1 - p) ** 2],
  att: (t, p) => [t + ((1 - t) * p) / (1 - p), (1 - t) / (1 - p) ** 2],
  atc: (t, p) => [(t * (1 - p)) / p + (1 - t), -t / p ** 2],
};

/** The weights of the control arm's regression and the treated arm's. */
export interface ArmWeights {
  control: Weighted;
  treated: Weighted;
}

const UNWEIGHTED: ArmWeights = { control: [1, 0], treated: [1, 0] };

/** IPWRA's arm weights: each arm reweighted to the part's population. */
const IPWRA_WEIGHTS: Record<Part, (p: number) => ArmWeights> = {
  ate: (p) => ({ control: [1 / (1 - p), 1 / (1 - p) ** 2], treated: [1 / p, -1 / p ** 2] }),
  att: (p) => ({ control: [p / (1 - p), 1 / (1 - p) ** 2], treated: [1, 0] }),
  atc: (p) => ({ control: [1, 0], treated: [(1 - p) / p, -1 / p ** 2] }),
};

/** The arm regressions' weights at a propensity: IPWRA's, or 1 for RA and AIPW. */
export const armWeights = (method: Method, part: Part, p: number): ArmWeights => (method === "ipwra" ? IPWRA_WEIGHTS[part](p) : UNWEIGHTED);

/** Each row's share of the population RA and IPWRA average over: 1 for the ATE, the treated (or the controls) each
 *  weighted by the inverse of their proportion. */
export function populationShares(part: Part, treatments: readonly number[]): number[] {
  if (part === "ate") return treatments.map(() => 1);
  const inPart = treatments.map((t) => (part === "att" ? t : 1 - t));
  const proportion = inPart.reduce((sum, value) => sum + value, 0) / treatments.length;
  return inPart.map((value) => value / proportion);
}
