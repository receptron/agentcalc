/**
 * Whether a GLM fit stands inside its family's range, read from the likelihood's own curvature. Fisher scoring
 * weighs a row whose mean nears a reachable edge ever more heavily (its information grows without bound), so its
 * steps there stall short of the edge; the observed score and curvature stay ordinary. At a candidate fit the
 * observed Newton correction d = X·H⁻¹·U, in the coordinate where the edge is finite (the mean under the identity
 * link, the predictor under the binomial's log link), must be within MEAN_SETTLE_SHARE of every row's distance from
 * the edge plus its rounding, and must not reach the edge. The correction is invariant to the columns' units and
 * reads each row's trials through its own likelihood. Pure.
 */

import type { FamilyName } from "./glm-families";
import type { LinkName } from "./glm-links";
import type { Matrix } from "./matrix-math";

// An interior fit's remaining correction is far below this share of a row's room; at a maximum on the edge it is about
// the whole room.
export const CORRECTION_SHARE = 1e-8;

/** One row's observed score and curvature, d ln L / dc and −d² ln L / dc², in the edge's coordinate c. */
export interface ObservedTerm {
  score: number;
  curvature: number;
}

/** The parts of a family and link with a reachable edge: the coordinate, its distance from the edge, the terms. */
export interface ObservedModel {
  coordinate: (eta: number, mean: number) => number;
  edgeDistance: (coordinate: number) => number;
  terms: (y: number, mean: number, weight: number) => ObservedTerm;
}

/** y·f(μ), read as 0 where y is 0 so a vanishing term never divides by an underflowed square. */
const scaledBy = (y: number, term: () => number): number => (y === 0 ? 0 : y * term());

const poissonIdentity: ObservedModel = {
  coordinate: (_eta, mean) => mean,
  edgeDistance: (mean) => mean,
  terms: (y, mean) => ({ score: (y - mean) / mean, curvature: scaledBy(y, () => 1 / (mean * mean)) }),
};

const binomialIdentity: ObservedModel = {
  coordinate: (_eta, mean) => mean,
  edgeDistance: (mean) => Math.min(mean, 1 - mean),
  terms: (y, mean, weight) => ({
    score: (weight * (y - mean)) / (mean * (1 - mean)),
    curvature: weight * (scaledBy(y, () => 1 / (mean * mean)) + scaledBy(1 - y, () => 1 / ((1 - mean) * (1 - mean)))),
  }),
};

// The binomial's log link reaches its upper edge, μ = 1, at η = 0.
const binomialLog: ObservedModel = {
  coordinate: (eta) => eta,
  edgeDistance: (eta) => -eta,
  terms: (y, mean, weight) => ({
    score: (weight * (y - mean)) / (1 - mean),
    curvature: scaledBy(1 - y, () => (weight * mean) / ((1 - mean) * (1 - mean))),
  }),
};

function negativeBinomialIdentity(alpha: number): ObservedModel {
  return {
    coordinate: (_eta, mean) => mean,
    edgeDistance: (mean) => mean,
    terms: (y, mean) => ({
      score: (y - mean) / (mean * (1 + alpha * mean)),
      curvature: scaledBy(y, () => 1 / (mean * mean)) - (alpha * (1 + alpha * y)) / (1 + alpha * mean) ** 2,
    }),
  };
}

/** The observed parts for a family and link whose edge a finite predictor reaches; undefined for the rest. */
export function observedFor(family: FamilyName, link: LinkName, alpha: number): ObservedModel | undefined {
  if (link === "identity" && family === "poisson") return poissonIdentity;
  if (link === "identity" && family === "binomial") return binomialIdentity;
  if (link === "identity" && family === "negativebinomial") return negativeBinomialIdentity(alpha);
  return link === "log" && family === "binomial" ? binomialLog : undefined;
}

/** The Cholesky factor's pivots stay above 0: the curvature is positive definite. */
export function positiveDefinite(matrix: Matrix): boolean {
  const factor: number[][] = [];
  return matrix.every((row, k) => {
    const lower = factor.reduce<number[]>(
      (entries, earlier, j) => [...entries, ((row[j] ?? 0) - dotUpTo(earlier, entries, j)) / (earlier[j] ?? Number.NaN)],
      [],
    );
    const pivot = (row[k] ?? 0) - dotUpTo(lower, lower, k);
    factor.push([...lower, Math.sqrt(pivot)]);
    return pivot > 0;
  });
}

const dotUpTo = (left: readonly number[], right: readonly number[], count: number): number =>
  left.slice(0, count).reduce((total, value, j) => total + value * (right[j] ?? 0), 0);

// The ulps of rounding each term of a linear predictor is allowed.
const PREDICTOR_ROUNDINGS = 4;

/** The rounding a row's linear predictor carries: Σ|x·β|, in ulps per term. */
export const predictorRounding = (entries: readonly number[], coefficients: readonly number[]): number =>
  PREDICTOR_ROUNDINGS * Number.EPSILON * entries.reduce((total, entry, j) => total + Math.abs(entry * (coefficients[j] ?? 0)), 0);

// The ulps of rounding each term of a score sum is allowed.
const SCORE_ROUNDINGS = 4;

/** The rounding each row's correction carries from its score sums: each sum's terms in ulps, through X·H⁻¹. */
export function correctionRounding(columns: readonly (readonly number[])[], covariance: Matrix, scores: readonly number[]): number[] {
  const sumErrors = columns.map(
    (column) => SCORE_ROUNDINGS * Number.EPSILON * column.reduce((total, entry, row) => total + Math.abs(entry * (scores[row] ?? 0)), 0),
  );
  const propagated = covariance.map((row) => row.reduce((total, value, j) => total + Math.abs(value) * (sumErrors[j] ?? 0), 0));
  return (columns[0] ?? []).map((_, row) => columns.reduce((total, column, j) => total + Math.abs((column[row] ?? 0) * (propagated[j] ?? 0)), 0));
}

/** One row's place, observed correction and rounding, as the acceptance test reads them. */
export interface RowCorrection {
  coordinate: number;
  correction: number;
  rounding: number;
}

/** Whether every row stands off the edge by more than its rounding, and its correction is settled and stays inside. */
export const correctionAccepted = (rows: readonly RowCorrection[], edgeDistance: (coordinate: number) => number): boolean =>
  rows.every(({ coordinate, correction, rounding }) => {
    const distance = edgeDistance(coordinate);
    return distance > rounding && Math.abs(correction) <= CORRECTION_SHARE * distance + rounding && edgeDistance(coordinate + correction) > 0;
  });
