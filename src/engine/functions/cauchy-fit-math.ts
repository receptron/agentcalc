/**
 * cauchy.fit: scipy has no rule of its own for the Cauchy and runs a general optimizer from the median
 * and half the interquartile range. DIST.FIT climbs from the same start by Newton's method where the
 * log-likelihood curves down and by the EM step (which always climbs) where it does not, to the
 * maximum scipy's optimizer stops near. With loc held, the scale's score falls through 0 once.
 */

import { percentileInclusive } from "./analysis-math";
import type { FamilyParameters } from "./distribution-fit-families";
import { rootOfIncreasing } from "./increasingRoot";
import { ascend, newtonStep, type Pair } from "./newton-ascent-math";
import { numpySum } from "./numpy-sum";

const [LOWER_QUARTILE, MEDIAN, UPPER_QUARTILE] = [0.25, 0.5, 0.75];
/** Two distinct values in equal shares: the likelihood peaks on a circle of maxima, not on a spike. */
const EVEN_PAIR = 2;

/** n log σ − Σ log(σ² + r²), r = x − μ: the log-likelihood less a constant; −∞ for σ ≤ 0. */
const logLikelihood =
  (values: number[]) =>
  ([mu, sigma]: Pair) =>
    sigma > 0 ? values.length * Math.log(sigma) - numpySum(values.map((x) => Math.log(sigma ** 2 + (x - mu) ** 2))) : -Infinity;

/** The EM step's move for the Cauchy, a t with one degree of freedom: weights 2σ² / (σ² + r²). */
function emMove(values: number[], [mu, sigma]: Pair): Pair {
  const weights = values.map((x) => (2 * sigma ** 2) / (sigma ** 2 + (x - mu) ** 2));
  const centre = numpySum(weights.map((w, i) => w * (values[i] ?? 0))) / numpySum(weights);
  const spread = Math.sqrt(numpySum(weights.map((w, i) => w * ((values[i] ?? 0) - centre) ** 2)) / values.length);
  return [centre - mu, spread - sigma];
}

/** The Newton step where the log-likelihood curves down at (μ, σ), else the EM move. */
const direction = (values: number[]) => (at: Pair) => {
  const [mu, sigma] = at;
  const rs = values.map((x) => x - mu);
  const ds = rs.map((r) => sigma ** 2 + r ** 2);
  const n = values.length;
  const gradient: Pair = [numpySum(rs.map((r, i) => (2 * r) / (ds[i] ?? 1))), n / sigma - numpySum(ds.map((d) => (2 * sigma) / d))];
  const bend = numpySum(rs.map((r, i) => (2 * (r ** 2 - sigma ** 2)) / (ds[i] ?? 1) ** 2));
  const cross = -numpySum(rs.map((r, i) => (4 * r * sigma) / (ds[i] ?? 1) ** 2));
  return newtonStep(gradient, [bend, cross, -n / sigma ** 2 - bend]) ?? emMove(values, at);
};

/** The fit with loc free, of the values standardised by scipy's start: the median and half the IQR. */
function freeFit(values: number[]): FamilyParameters | null {
  const [low, centre, high] = [LOWER_QUARTILE, MEDIAN, UPPER_QUARTILE].map((k) => percentileInclusive(values, k));
  if (typeof low !== "number" || typeof centre !== "number" || typeof high !== "number" || !(high > low)) return null;
  const spread = (high - low) / 2;
  const standardised = values.map((x) => (x - centre) / spread);
  const fitted = ascend({ logLikelihood: logLikelihood(standardised), direction: direction(standardised) }, [0, 1]);
  return fitted === null ? null : { shapes: [], loc: centre + spread * fitted[0], scale: spread * fitted[1] };
}

/** The fit with loc held: the scale where Σ r² / (σ² + r²) = n/2. */
function heldFit(values: number[], loc: number): FamilyParameters | null {
  const score = (sigma: number) => values.length / 2 - numpySum(values.map((x) => (x - loc) ** 2 / (sigma ** 2 + (x - loc) ** 2)));
  const scale = rootOfIncreasing(score, 1);
  return scale === null ? null : { shapes: [], loc, scale };
}

/** How many copies of each distinct value the sample holds. */
const copiesOf = (values: number[]): number[] => [...values.reduce((tally, x) => tally.set(x, (tally.get(x) ?? 0) + 1), new Map<number, number>()).values()];

/** Free loc: a value holding half or more, unless the sample is two values in equal shares. */
function freeTiedHalf(values: number[]): boolean {
  const copies = copiesOf(values);
  const evenPair = copies.length === EVEN_PAIR && copies[0] === copies[1];
  return 2 * Math.max(...copies) >= values.length && !evenPair;
}

// No maximum with half tied (Copas 1975); a count, as t's SPIKE_SHARE scale threshold misses exactly half.
export function tiedHalf(values: number[], loc: number | null): boolean {
  return loc === null ? freeTiedHalf(values) : 2 * values.filter((x) => x === loc).length >= values.length;
}

export const cauchyFit = (values: number[], loc: number | null): FamilyParameters | null =>
  tiedHalf(values, loc) ? null : loc === null ? freeFit(values) : heldFit(values, loc);
