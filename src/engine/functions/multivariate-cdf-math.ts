/**
 * The multivariate normal and Student t distribution functions P(X ≤ x), as scipy's multivariate_normal.cdf and
 * multivariate_t.cdf: the univariate distribution function for one variable (df not rounded), Genz's bivariate
 * forms for two (the t's when ν is a whole number up to a cap, quadrature otherwise), and above that Genz's separation of variables over a fixed rank-one lattice, the variables ordered by Genz and
 * Bretz's rule (most constrained first). The covariance (shape) is refused as the densities refuse it. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { bivariateNormalCdf } from "./bivariate-normal-math";
import { bivariateStudentCdf } from "./bivariate-student-math";
import { normalCdf, normalDensity, studentCdf, studentCdfFromBeta } from "./distribution-math";
import { integrandNormalQuantile, integrandStudentQuantile } from "./integrand-quantile-math";
import { symmetricPart } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { definite } from "./multivariate-sample-math";
import { LATTICE_DIMENSION_CAP, latticeMean } from "./rank-one-lattice-math";

type Read<T> = T | SpreadsheetError;

/** The most variables a distribution function takes: the lattice integrates over one fewer. */
export const CDF_DIMENSION_CAP = LATTICE_DIMENSION_CAP + 1;
// A probability the quantiles are asked for, kept off 0 and 1, where they are infinite.
const SMALLEST_SHARE = Number.MIN_VALUE;
const LARGEST_SHARE = 1 - Number.EPSILON / 2;
// A t draw is held to this size, so that the sum of every draw's square stays finite for a heavy-tailed t whose
// quantile at a small share passes the largest double.
const LARGEST_DRAW = Math.sqrt(Number.MAX_VALUE / CDF_DIMENSION_CAP);

/** The Cholesky factor of the reordered covariance, and the bounds in the same order. */
interface OrderedFactor {
  lower: number[][];
  bounds: number[];
}

/** Σ over m < i of row[m] · values[m]. */
const partialDot = (row: readonly number[], values: readonly number[], i: number): number =>
  values.slice(0, i).reduce((total, value, m) => total + (row[m] ?? 0) * value, 0);

/** Swaps entries i and j of a list in place. */
function swap<T>(list: T[], i: number, j: number): void {
  const first = list[i];
  const second = list[j];
  if (first === undefined || second === undefined) return;
  list[i] = second;
  list[j] = first;
}

/** Swaps variables i and j: rows and columns of the covariance, rows of the factor so far, and the bounds. */
function swapVariables(work: { sigma: number[][]; lower: number[][]; bounds: number[] }, i: number, j: number): void {
  swap(work.sigma, i, j);
  work.sigma.forEach((row) => swap(row, i, j));
  swap(work.lower, i, j);
  swap(work.bounds, i, j);
}

/** Variable j's standardised bound given the first i variables' expected values. */
function conditionalBound(work: { sigma: number[][]; lower: number[][]; bounds: number[] }, means: readonly number[], i: number, j: number): number {
  const row = work.lower[j] ?? [];
  const spread = Math.sqrt((work.sigma[j]?.[j] ?? 0) - partialDot(row, row, i));
  return ((work.bounds[j] ?? 0) - partialDot(row, means, i)) / spread;
}

/** E[Z | Z ≤ c] for a standard normal Z. */
function truncatedMean(c: number): number {
  const mass = normalCdf(c);
  return mass > 0 ? -normalDensity(c) / mass : c;
}

/** Fills column i of the factor once variable i has been chosen. */
function factorColumn(work: { sigma: number[][]; lower: number[][] }, i: number): void {
  const own = work.lower[i] ?? [];
  const pivot = Math.sqrt((work.sigma[i]?.[i] ?? 0) - partialDot(own, own, i));
  own[i] = pivot;
  work.lower.slice(i + 1).forEach((row, offset) => {
    row[i] = ((work.sigma[i + 1 + offset]?.[i] ?? 0) - partialDot(row, own, i)) / pivot;
  });
}

/** The factor with the variables ordered by Genz and Bretz: at each step the one least likely to meet its bound. */
function orderedFactor(covariance: Matrix, bounds: readonly number[]): OrderedFactor {
  const k = bounds.length;
  const work = { sigma: covariance.map((row) => [...row]), lower: covariance.map(() => Array.from({ length: k }, () => 0)), bounds: [...bounds] };
  const means: number[] = [];
  Array.from({ length: k }, (_, i) => i).forEach((i) => {
    const candidates = Array.from({ length: k - i }, (_, offset) => i + offset);
    const chances = candidates.map((j) => normalCdf(conditionalBound(work, means, i, j)));
    const pick = candidates[chances.indexOf(Math.min(...chances))] ?? i;
    swapVariables(work, i, pick);
    const c = conditionalBound(work, means, i, i);
    factorColumn(work, i);
    means.push(truncatedMean(c));
  });
  return { lower: work.lower, bounds: work.bounds };
}

const share = (w: number, mass: number): number => Math.min(LARGEST_SHARE, Math.max(SMALLEST_SHARE, w * mass));

/** Genz's integrand for the normal: the product of each variable's conditional chance, each earlier variable
 *  drawn at w's share of its own. */
const normalIntegrand =
  ({ lower, bounds }: OrderedFactor) =>
  (w: readonly number[]): number => {
    const drawn: number[] = [];
    return lower.reduce((product, row, i) => {
      if (product === 0) return 0;
      const mass = normalCdf(((bounds[i] ?? 0) - partialDot(row, drawn, i)) / (row[i] ?? 1));
      if (i < lower.length - 1) drawn.push(integrandNormalQuantile(share(w[i] ?? 0, mass)));
      return product * mass;
    }, 1);
  };

/** The same for the t: given the first i spherical t components with squares summing to S, the next one times
 *  √((ν + i)/(ν + S)) is a t with ν + i degrees of freedom (Genz & Bretz). */
const studentIntegrand =
  ({ lower, bounds }: OrderedFactor, df: number) =>
  (w: readonly number[]): number => {
    const drawn: number[] = [];
    const state = { squares: 0 };
    return lower.reduce((product, row, i) => {
      if (product === 0) return 0;
      const stretch = Math.sqrt((df + i) / (df + state.squares));
      const mass = studentCdfFromBeta((((bounds[i] ?? 0) - partialDot(row, drawn, i)) / (row[i] ?? 1)) * stretch, df + i);
      if (i < lower.length - 1) {
        const t = Math.max(-LARGEST_DRAW, Math.min(LARGEST_DRAW, integrandStudentQuantile(share(w[i] ?? 0, mass), df + i) / stretch));
        drawn.push(t);
        state.squares += t * t;
      }
      return product * mass;
    }, 1);
  };

/** The two variables standardised: each bound over its spread, and their correlation. */
function standardisedPair(covariance: Matrix, bounds: readonly number[]): { h: number; k: number; r: number } {
  const [first = 0, second = 0] = bounds;
  const [a = 1, b = 1] = covariance.map((row, i) => Math.sqrt(row[i] ?? 1));
  return { h: first / a, k: second / b, r: (covariance[0]?.[1] ?? 0) / (a * b) };
}

/** P(X ≤ x) for one point's bounds x − μ. */
function normalAt(covariance: Matrix, bounds: readonly number[]): number {
  if (bounds.length === 1) return normalCdf((bounds[0] ?? 0) / Math.sqrt(covariance[0]?.[0] ?? 1));
  if (bounds.length === 2) {
    const { h, k, r } = standardisedPair(covariance, bounds);
    return bivariateNormalCdf(h, k, r);
  }
  return latticeMean(normalIntegrand(orderedFactor(covariance, bounds)), bounds.length - 1);
}

/** P(X ≤ x) for one point's bounds x − location. */
function studentAt(shape: Matrix, bounds: readonly number[], df: number): number {
  if (bounds.length === 1) return studentCdf((bounds[0] ?? 0) / Math.sqrt(shape[0]?.[0] ?? 1), df);
  if (bounds.length === 2) {
    const { h, k, r } = standardisedPair(shape, bounds);
    return bivariateStudentCdf(h, k, r, df);
  }
  return latticeMean(studentIntegrand(orderedFactor(shape, bounds), df), bounds.length - 1);
}

const boundsOf = (point: readonly number[], centre: readonly number[]): number[] => point.map((value, at) => value - (centre[at] ?? 0));

/** The covariance as the density reads it (each entry and its mirror averaged), or its refusal, or #NUM! past
 *  the dimension cap. */
function acceptedMatrix(matrix: Matrix): Read<Matrix> {
  if (matrix.length > CDF_DIMENSION_CAP) return NUM_ERROR;
  const factor = definite(matrix);
  return isSpreadsheetErrorValue(factor) ? factor : symmetricPart(matrix);
}

/** P(X ≤ x) at each point for the normal with this mean and covariance, or the covariance's refusal. */
export function normalCdfs(points: readonly (readonly number[])[], mean: readonly number[], covariance: Matrix): Read<number[]> {
  const accepted = acceptedMatrix(covariance);
  return isSpreadsheetErrorValue(accepted) ? accepted : points.map((point) => normalAt(accepted, boundsOf(point, mean)));
}

/** P(X ≤ x) at each point for the t with this location, shape and ν; ν at or below 0 is #NUM!. */
export function studentCdfs(points: readonly (readonly number[])[], location: readonly number[], shape: Matrix, df: number): Read<number[]> {
  if (!(df > 0)) return NUM_ERROR;
  const accepted = acceptedMatrix(shape);
  return isSpreadsheetErrorValue(accepted) ? accepted : points.map((point) => studentAt(accepted, boundsOf(point, location), df));
}
