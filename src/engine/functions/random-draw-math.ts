/**
 * RANDOM.DRAW's families and the checks numpy's RandomState makes before it draws (`mtrand.pyx`): a
 * parameter tuple in `simulate`'s order read into the distribution the shared legacy draws take.
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Distribution } from "./numpy-legacy-draws-math";

export const DRAW_FAMILIES = ["normal", "uniform", "triangular", "lognormal", "gamma", "weibull", "expon", "beta", "pert"] as const;
export type DrawFamily = (typeof DRAW_FAMILIES)[number];

/** How many parameters each family takes: the fewest, and the most with loc (and beta's scale). */
const ARITY: Record<DrawFamily, [number, number]> = {
  normal: [2, 2],
  uniform: [2, 2],
  triangular: [3, 3],
  lognormal: [2, 2],
  gamma: [2, 3],
  weibull: [2, 3],
  expon: [1, 2],
  beta: [2, 4],
  pert: [3, 3],
};

/** The family read from a full tuple (loc 0 and beta's scale 1 filled in). */
function familyOf(family: DrawFamily, [p = 0, q = 0, r = 0, s = 1]: number[]): Distribution {
  switch (family) {
    case "normal":
      return { distribution: "normal", mean: p, sd: q };
    case "uniform":
      return { distribution: "uniform", low: p, high: q };
    case "triangular":
    case "pert":
      return { distribution: family, low: p, mode: q, high: r };
    case "lognormal":
      return { distribution: "lognormal", mean: p, sigma: q };
    case "gamma":
      return { distribution: "gamma", a: p, scale: q, loc: r };
    case "weibull":
      return { distribution: "weibull", c: p, scale: q, loc: r };
    case "expon":
      return { distribution: "expon", scale: p, loc: q };
    case "beta":
      return { distribution: "beta", a: p, b: q, loc: r, scale: s };
  }
}

/** A mode between distinct ends, as numpy's triangular requires (and PERT's shapes need). */
const ordered = (low: number, mode: number, high: number): boolean => low <= mode && mode <= high && low < high;

/** Whether numpy draws from the distribution: the refusals of its method of that name. */
function numpyAccepts(given: Distribution): boolean {
  switch (given.distribution) {
    case "normal":
      return given.sd >= 0;
    case "uniform":
      return Number.isFinite(given.high - given.low);
    case "triangular":
    case "pert":
      return ordered(given.low, given.mode, given.high);
    case "lognormal":
      return given.sigma >= 0;
    case "gamma":
      return given.a >= 0 && given.scale >= 0;
    case "weibull":
      return given.c >= 0 && given.scale >= 0;
    case "expon":
      return given.scale >= 0;
    case "beta":
      return given.a > 0 && given.b > 0 && given.scale >= 0;
    default:
      return false;
  }
}

/** The distribution `params` give `family`: #VALUE! for the wrong count, #NUM! where numpy refuses them. */
export function drawnDistribution(family: DrawFamily, params: number[]): Distribution | SpreadsheetError {
  const [fewest, most] = ARITY[family];
  if (params.length < fewest || params.length > most) return VALUE_ERROR;
  if (!params.every(Number.isFinite)) return NUM_ERROR;
  const given = familyOf(family, params);
  return numpyAccepts(given) ? given : NUM_ERROR;
}
