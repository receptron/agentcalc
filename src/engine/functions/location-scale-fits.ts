/**
 * DIST.FIT's fits of cauchy, laplace, logistic, uniform, gumbel_r, gumbel_l and rayleigh, as scipy.stats'
 * `fit` makes them: laplace, uniform and rayleigh in scipy's closed forms; gumbel's scale where scipy's
 * score equation is 0, solved to the last bits; logistic's and cauchy's likelihood maximised (scipy
 * stops its solvers near the maximum, so its parameters agree to their tolerance and its loglik is
 * never above DIST.FIT's). Each answers null for data it cannot fit.
 */

import { rootOfIncreasing } from "./increasingRoot";
import { cauchyFit } from "./cauchy-fit-math";
import { logisticFit } from "./logistic-fit-math";
import { numpyMean, numpySum } from "./numpy-sum";
import { scipyMedian } from "./robust-slopes-math";
import type { FamilyParameters } from "./distribution-fit-families";

type Fitter = (values: number[], loc: number | null) => FamilyParameters | null;

/** Where scipy starts gumbel's scale search, its default `scale`. */
const GUMBEL_START = 1;

const located = (loc: number, scale: number): FamilyParameters => ({ shape: Number.NaN, loc, scale });
const smallest = (values: number[]): number => values.reduce((least, x) => Math.min(least, x), Infinity);
const largest = (values: number[]): number => values.reduce((most, x) => Math.max(most, x), -Infinity);

/** laplace.fit: the median (or loc given) and the mean absolute deviation from it. */
const laplaceFit: Fitter = (values, loc) => {
  const centre = loc ?? scipyMedian(values);
  return located(centre, numpySum(values.map((x) => Math.abs(x - centre))) / values.length);
};

/** uniform.fit: the smallest value and the range, or loc given and the largest less it (none below it). */
const uniformFit: Fitter = (values, loc) => {
  if (loc === null) return located(smallest(values), largest(values) - smallest(values));
  return smallest(values) < loc ? null : located(loc, largest(values) - loc);
};

/** rayleigh.fit(floc=loc): √(Σ(x − loc)² / 2n); null with a value at or below loc. */
const rayleighFit: Fitter = (values, loc) => {
  const origin = loc ?? 0;
  if (values.some((x) => x <= origin)) return null;
  return located(origin, (numpySum(values.map((x) => (x - origin) ** 2)) / (2 * values.length)) ** (1 / 2));
};

/** log Σ exp(t), as scipy.special.logsumexp shifts it by the largest t. */
function logSumExp(terms: number[]): number {
  const top = largest(terms);
  return top + Math.log(numpySum(terms.map((t) => Math.exp(t - top))));
}

/** gumbel_r's score in the scale with loc free: mean − (values averaged with weights e^(−x/s)) − s. */
function freeScore(values: number[]): (scale: number) => number {
  const mean = numpyMean(values);
  return (scale) => {
    const logWeights = values.map((x) => -x / scale);
    const top = largest(logWeights);
    const weights = logWeights.map((w) => Math.exp(w - top));
    return mean - numpySum(weights.map((w, at) => w * (values[at] ?? 0))) / numpySum(weights) - scale;
  };
}

/** gumbel_r's score in the scale with loc held: Σ((loc − x)·e^((loc − x)/s) + x) − n(loc + s). */
const heldScore =
  (values: number[], loc: number) =>
  (scale: number): number =>
    numpySum(values.map((x) => (loc - x) * Math.exp((loc - x) / scale) + x)) - values.length * (loc + scale);

/** gumbel_r.fit: the scale where its score is 0 (it falls through 0 as the scale grows), then loc from it. */
const gumbelRightFit: Fitter = (values, loc) => {
  const score = loc === null ? freeScore(values) : heldScore(values, loc);
  const scale = rootOfIncreasing((s) => -score(s), GUMBEL_START);
  if (scale === null) return null;
  return located(loc ?? -scale * (logSumExp(values.map((x) => -x / scale)) - Math.log(values.length)), scale);
};

/** gumbel_l.fit: gumbel_r's of the negated values (and loc), loc negated back. */
const gumbelLeftFit: Fitter = (values, loc) => {
  const mirrored = gumbelRightFit(
    values.map((x) => -x),
    loc === null ? null : -loc,
  );
  return mirrored === null ? null : located(-mirrored.loc, mirrored.scale);
};

export const LOCATION_SCALE_FITTERS = {
  cauchy: cauchyFit,
  laplace: laplaceFit,
  logistic: logisticFit,
  uniform: uniformFit,
  gumbel_r: gumbelRightFit,
  gumbel_l: gumbelLeftFit,
  rayleigh: rayleighFit,
} satisfies Record<string, Fitter>;
