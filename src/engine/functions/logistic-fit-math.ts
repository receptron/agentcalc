/**
 * logistic.fit: where both score equations scipy solves are 0. With loc free the log-likelihood is
 * concave in (τ, m) = (1/scale, loc/scale), so Newton's method from the moments climbs to the one
 * maximum; with loc held, the scale's score falls through 0 once as the scale grows.
 */

import type { FamilyParameters } from "./distribution-fit-families";
import { rootOfIncreasing } from "./increasingRoot";
import { ascend, newtonStep, type Pair } from "./newton-ascent-math";
import { numpyMean, numpyStd, numpySum } from "./numpy-sum";

/** The logistic's standard deviation is π/√3 times its scale. */
const SCALE_PER_SD = Math.sqrt(3) / Math.PI;

const logDensity = (z: number): number => -Math.abs(z) - 2 * Math.log1p(Math.exp(-Math.abs(z)));
/** e^(−|z|) / (1 + e^(−|z|))², the density, which is minus half the log-density's second derivative. */
function density(z: number): number {
  const tail = Math.exp(-Math.abs(z));
  return tail / (1 + tail) ** 2;
}

/** Σ log-density of τx − m, plus n log τ: −∞ for τ ≤ 0. */
const naturalLogLikelihood = (values: number[]) => (at: Pair) =>
  at[0] > 0 ? values.length * Math.log(at[0]) + numpySum(values.map((x) => logDensity(at[0] * x - at[1]))) : -Infinity;

/** The Newton step in (τ, m): the log-density's slopes are −tanh(z/2) and −2·density(z). */
const naturalDirection = (values: number[]) => (at: Pair) => {
  const zs = values.map((x) => at[0] * x - at[1]);
  const slopes = zs.map((z) => -Math.tanh(z / 2));
  const curvatures = zs.map((z) => -2 * density(z));
  const n = values.length;
  const gradient: Pair = [n / at[0] + numpySum(slopes.map((s, i) => s * (values[i] ?? 0))), -numpySum(slopes)];
  const xx = -n / at[0] ** 2 + numpySum(curvatures.map((c, i) => c * (values[i] ?? 0) ** 2));
  return newtonStep(gradient, [xx, -numpySum(curvatures.map((c, i) => c * (values[i] ?? 0))), numpySum(curvatures)]);
};

/** The fit with loc free, of the values standardised by their mean and standard deviation. */
function freeFit(values: number[]): FamilyParameters | null {
  const [mean, sd] = [numpyMean(values), numpyStd(values)];
  if (!(sd > 0)) return null;
  const standardised = values.map((x) => (x - mean) / sd);
  const natural = ascend({ logLikelihood: naturalLogLikelihood(standardised), direction: naturalDirection(standardised) }, [1 / SCALE_PER_SD, 0]);
  return natural === null ? null : { shape: Number.NaN, loc: mean + (sd * natural[1]) / natural[0], scale: sd / natural[0] };
}

/** The fit with loc held: the scale where Σ c·tanh(c/2) = n, c = (x − loc) / scale. */
function heldFit(values: number[], loc: number): FamilyParameters | null {
  const score = (scale: number) => numpySum(values.map((x) => ((x - loc) / scale) * Math.tanh((x - loc) / scale / 2))) - values.length;
  const scale = rootOfIncreasing((s) => -score(s), 1);
  return scale === null ? null : { shape: Number.NaN, loc, scale };
}

export const logisticFit = (values: number[], loc: number | null): FamilyParameters | null => (loc === null ? freeFit(values) : heldFit(values, loc));
