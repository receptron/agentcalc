/**
 * Whether a GLM fit stands inside its family's range, read from the likelihood's own curvature. Fisher scoring
 * weighs a row whose mean nears a reachable edge ever more heavily (its information grows without bound), so its
 * steps there stall short of the edge; the observed score and curvature stay ordinary. At a candidate fit the
 * observed Newton correction d = X·H⁻¹·U, in the coordinate where the edge is finite (the mean under the identity
 * link, the predictor under the binomial's log link), must be within CORRECTION_SHARE of every row's distance from
 * the edge plus its rounding, and must not reach the edge. The correction is invariant to the columns' units and
 * reads each row's trials through its own likelihood. Pure.
 */

import type { FamilyName } from "./glm-families";
import type { LinkName } from "./glm-links";
import type { Matrix } from "./matrix-math";
import { termSize } from "./glm-settle-math";
import { exactDot, exactSum } from "./exact-residual-math";

// An interior fit's remaining correction is far below this share of a row's room; at a maximum on the edge it is about
// the whole room.
export const CORRECTION_SHARE = 1e-8;

/** One row's observed score and curvature, d ln L / dc and −d² ln L / dc², in the edge's coordinate c. */
export interface ObservedTerm {
  score: number;
  curvature: number;
}

/** The parts of a family and link with a reachable edge: the coordinate, its distance from the edge, the terms from
 *  y, the row's predictor and mean and its weight, and whether the log-likelihood is concave in the coefficients. */
export interface ObservedModel {
  coordinate: (eta: number, mean: number) => number;
  edgeDistance: (coordinate: number) => number;
  /** `failure` is the row's observed failure share where its counts give it more closely than 1 − y. */
  terms: (y: number, eta: number, mean: number, weight: number, failure?: number) => ObservedTerm;
  /** The row's log-likelihood gain when its predictor moves by `move` from a place, taken from the move itself rather
   *  than by subtracting two log-likelihoods or two rounded predictors. */
  gain: (y: number, from: Place, move: number, weight: number, failure?: number) => number;
  concave: boolean;
}

/** A row's predictor and mean. */
export interface Place {
  eta: number;
  mean: number;
}

/** y·ln(1 + share), read as 0 where y is 0. */
const timesLogOnePlus = (y: number, share: number): number => (y === 0 ? 0 : y * Math.log1p(share));

/** y/m, read as 0 where y is 0 so a vanishing term never divides by an underflowed m. */
const ratio = (y: number, m: number): number => (y === 0 ? 0 : y / m);
/** y/m², divided twice so neither m² nor its reciprocal overflows or underflows first. */
const ratioSquared = (y: number, m: number): number => ratio(y, m) / m;

const poissonIdentity: ObservedModel = {
  coordinate: (_eta, mean) => mean,
  edgeDistance: (mean) => mean,
  terms: (y, _eta, mean) => ({ score: (y - mean) / mean, curvature: ratioSquared(y, mean) }),
  gain: (y, from, move) => timesLogOnePlus(y, move / from.mean) - move,
  concave: true,
};

const binomialIdentity: ObservedModel = {
  coordinate: (_eta, mean) => mean,
  edgeDistance: (mean) => Math.min(mean, 1 - mean),
  terms: (y, _eta, mean, weight) => ({
    score: (weight * (y - mean)) / (mean * (1 - mean)),
    curvature: weight * (ratioSquared(y, mean) + ratioSquared(1 - y, 1 - mean)),
  }),
  gain: (y, from, move, weight) => weight * (timesLogOnePlus(y, move / from.mean) + timesLogOnePlus(1 - y, -move / (1 - from.mean))),
  concave: true,
};

// The binomial's log link reaches its upper edge, μ = 1, at η = 0; 1 − μ is taken from η, as 1 − e^η loses it near 1,
// and the score is y − f·μ/(1 − μ), f the failure share, which keeps μ where 1 − μ rounds to 1.
const HALF_MEAN = 0.5;
const binomialLog: ObservedModel = {
  coordinate: (eta) => eta,
  edgeDistance: (eta) => -eta,
  terms: (y, eta, mean, weight, failure) => {
    const fittedFailure = -Math.expm1(eta);
    const failureOdds = ratio(failure ?? 1 - y, fittedFailure) * mean;
    // y − f·μ/q is (q − f)/q, which keeps the failure shares' difference where y and f·μ/q both round near 1.
    const score = failure !== undefined && mean > HALF_MEAN ? (fittedFailure - failure) / fittedFailure : y - failureOdds;
    return { score: weight * score, curvature: (weight * failureOdds) / fittedFailure };
  },
  // ln(1 − e^η′) − ln(1 − e^η) = ln(1 − e^η·(e^(η′ − η) − 1)/(1 − e^η)).
  gain: (y, from, move, weight, failure = 1 - y) => weight * (y * move + timesLogOnePlus(failure, (-from.mean * Math.expm1(move)) / -Math.expm1(from.eta))),
  concave: true,
};

// The curvature y/μ² − α(1 + αy)/(1 + αμ)², factored so that it does not cancel to 0 where y is near μ and large.
function negativeBinomialIdentity(alpha: number): ObservedModel {
  return {
    coordinate: (_eta, mean) => mean,
    edgeDistance: (mean) => mean,
    terms: (y, _eta, mean) => {
      const spread = mean * (1 + alpha * mean);
      const share = (alpha * mean) / (1 + alpha * mean);
      return { score: (y - mean) / spread, curvature: (ratio(y, mean) + share * (ratio(y, mean) - 1)) / spread };
    },
    gain: (y, from, move) => timesLogOnePlus(y, move / from.mean) - (y + 1 / alpha) * Math.log1p((alpha * move) / (1 + alpha * from.mean)),
    concave: false,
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
  PREDICTOR_ROUNDINGS * Number.EPSILON * termSize(entries, coefficients);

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

/** The rounding one row's correction carries from the score sums, each row's score projected onto it through X·H⁻¹
 *  before its magnitude is taken: the sums are exact, so a score's rounding moves every column alike, and H⁻¹'s large
 *  entries of opposite sign (a year beside the constant) cancel in that projection. Never above correctionRounding. */
export function projectedCorrectionRounding(columns: readonly (readonly number[])[], covariance: Matrix, scores: readonly number[], row: number): number {
  const direction = covariance.map((line) => columns.reduce((total, column, j) => total + (column[row] ?? 0) * (line[j] ?? 0), 0));
  const projected = scores.map((score, other) => Math.abs(columns.reduce((total, column, j) => total + (direction[j] ?? 0) * (column[other] ?? 0), 0) * score));
  const sums = columns.map((column) => Math.abs(exactDot(column, scores)));
  return SCORE_ROUNDINGS * Number.EPSILON * (exactSum(projected) + sums.reduce((total, sum, j) => total + Math.abs(direction[j] ?? 0) * sum, 0));
}

/** One row's place, observed correction and rounding, as the acceptance test reads them; `tighterRounding`, where
 *  given, is a costlier bound on the same rounding, consulted only for a row the first one would refuse. */
export interface RowCorrection {
  coordinate: number;
  correction: number;
  rounding: number;
  tighterRounding?: () => number;
}

/** Whether a row stands off the edge by more than a rounding, and its correction is settled and stays inside. */
function rowAccepted({ coordinate, correction }: RowCorrection, rounding: number, edgeDistance: (coordinate: number) => number): boolean {
  const distance = edgeDistance(coordinate);
  return distance > rounding && Math.abs(correction) <= CORRECTION_SHARE * distance + rounding && edgeDistance(coordinate + correction) > 0;
}

/** Whether every row is accepted, by its rounding or, where that refuses it, by its tighter rounding. */
export const correctionAccepted = (rows: readonly RowCorrection[], edgeDistance: (coordinate: number) => number): boolean =>
  rows.every(
    (row) => rowAccepted(row, row.rounding, edgeDistance) || (row.tighterRounding !== undefined && rowAccepted(row, row.tighterRounding(), edgeDistance)),
  );

/** Whether a move raised the likelihood: its gain, or for a concave likelihood a slope still rising at the move's end,
 *  which certifies the whole move where the gain is below what two likelihood totals can resolve. */
export const moveRises = (concave: boolean, endSlope: number, gain: number): boolean => gain > 0 || (concave && endSlope >= 0);
