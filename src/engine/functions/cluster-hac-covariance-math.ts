/**
 * Cluster-robust and HAC (Newey-West) covariances of a least-squares fit, as statsmodels' `cov_cluster`
 * and `cov_hac`: (XᵀX)⁻¹ S (XᵀX)⁻¹ with S built from the scores xᵢeᵢ. Cluster sums the scores within
 * each group and adds their outer products, times G/(G − 1)·(n − 1)/(n − k); HAC adds to Σ sᵢsᵢᵀ each
 * lag's cross products weighted by the Bartlett kernel 1 − l/(L + 1), times n/(n − k) when corrected.
 * Where the caller's score source allows it and the design is within the exact scores' work budget, S is the Gram
 * matrix of exact group or run sums in the coefficients' coordinates (score-rows-math.ts), HAC's lag products the
 * overlaps of runs of L + 1 neighbours, each run's outer product over L + 1, so a variance is a sum of squares.
 * Otherwise the scores are taken in LINEST's orthogonal basis in doubles, as robust-covariance-math.ts takes HC's.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { orthogonalise, unitUpperInverse, type Orthogonalised } from "./linest-math";
import { congruent } from "./robust-covariance-math";
import {
  coefficientNumerators,
  designRows,
  roundedScores,
  exactScoreInputs,
  GIVEN_RESIDUALS,
  type DesignSums,
  type ExactScoreInputs,
  type ScoreSource,
} from "./exact-scores-math";
import { groupSums, unitWeights, weightedGram, windowSums } from "./score-rows-math";
import { sourceRankBound } from "./mean-fit-rank-math";
import { withRobustDoubles, withWaldCovariance } from "./wald-covariance-math";
import type { ExactWald } from "./exact-wald-math";
import { observationSpan } from "./exact-wald-rank-math";

type Read<T> = T | SpreadsheetError;

/** Cluster's groups, each observation's group as an index from 0 to count − 1, and whether statsmodels'
 *  G/(G − 1)·(n − 1)/(n − k) multiplies it (unless false, as linearmodels leaves it); or HAC's maxlags
 *  and whether n/(n − k) multiplies it. */
export type ScoreRule =
  { kind: "cluster"; groups: readonly number[]; count: number; corrected?: boolean } | { kind: "hac"; maxLags: number; corrected: boolean };

/** Each observation's score in the basis' coordinates: basisⱼᵢ eᵢ / Dⱼ. */
const scoresOf = (basis: readonly number[][], squaredLengths: readonly number[], residuals: readonly number[]): number[][] =>
  residuals.map((residual, row) => basis.map((column, j) => ((column[row] ?? 0) * residual) / (squaredLengths[j] ?? 1)));

/** Σ aᵢ bᵢᵀ over paired vectors of `size`. */
const crossSum = (lefts: readonly number[][], rights: readonly number[][], size: number): number[][] =>
  Array.from({ length: size }, (_, j) =>
    Array.from({ length: size }, (_cell, l) => lefts.reduce((sum, left, i) => sum + (left[j] ?? 0) * (rights[i]?.[l] ?? 0), 0)),
  );

const plus = (a: readonly number[][], b: readonly number[][], weight: number): number[][] =>
  a.map((row, j) => row.map((value, l) => value + weight * ((b[j]?.[l] ?? 0) + (b[l]?.[j] ?? 0))));

/** The scores summed within each group, in doubles. */
function scoreGroupSums(scores: readonly number[][], groups: readonly number[], count: number, size: number): number[][] {
  const sums = Array.from({ length: count }, () => Array.from({ length: size }, () => 0));
  scores.forEach((score, row) => {
    const sum = sums[groups[row] ?? 0];
    score.forEach((value, j) => {
      if (sum) sum[j] = (sum[j] ?? 0) + value;
    });
  });
  return sums;
}

/** HAC's S: Σ sᵢsᵢᵀ plus, for each lag l up to L, (1 − l/(L + 1)) times the lag's products both ways. */
function hacMiddle(scores: readonly number[][], maxLags: number, size: number): number[][] {
  const lags = Array.from({ length: maxLags }, (_, index) => index + 1);
  return lags.reduce(
    (sum, lag) => plus(sum, crossSum(scores.slice(lag), scores.slice(0, scores.length - lag), size), 1 - lag / (maxLags + 1)),
    crossSum(scores, scores, size),
  );
}

/** The middle of the sandwich and the factor that multiplies it: one group is #DIV/0!, maxlags at
 *  least n #NUM!. */
function middleOf(scores: readonly number[][], rule: ScoreRule, size: number): Read<{ middle: number[][]; factor: number }> {
  const n = scores.length;
  const df = n - size;
  if (rule.kind === "cluster") {
    if (rule.count < 2) return DIV_ZERO_ERROR;
    const sums = scoreGroupSums(scores, rule.groups, rule.count, size);
    const factor = rule.corrected === false ? 1 : (rule.count / (rule.count - 1)) * ((n - 1) / df);
    return { middle: crossSum(sums, sums, size), factor };
  }
  if (rule.maxLags >= n) return NUM_ERROR;
  return { middle: hacMiddle(scores, rule.maxLags, size), factor: rule.corrected ? n / df : 1 };
}

/** The factor that multiplies the outer products of the summed rows: cluster's G/(G − 1)·(n − 1)/(n − k) unless
 *  uncorrected, HAC's n/(n − k) when corrected, over L + 1 runs. One group is #DIV/0!, maxlags at least n #NUM!. */
function sumsFactor(rule: ScoreRule, n: number, size: number): Read<number> {
  const df = n - size;
  if (rule.kind === "cluster") {
    if (rule.count < 2) return DIV_ZERO_ERROR;
    return rule.corrected === false ? 1 : (rule.count / (rule.count - 1)) * ((n - 1) / df);
  }
  if (rule.maxLags >= n) return NUM_ERROR;
  return (rule.corrected ? n / df : 1) / (rule.maxLags + 1);
}

/** The rows whose outer products, summed and times the factor, are the middle of the sandwich: cluster's group sums, or
 *  HAC's sums over every run of up to L + 1 neighbours, the ends' shorter runs included. A pair l apart shares L + 1 − l
 *  runs, so over L + 1 that is the Bartlett kernel. */
const exactSums = (rows: DesignSums, rule: ScoreRule, size: number): DesignSums =>
  rule.kind === "cluster" ? groupSums(rows, rule.groups, rule.count, size) : windowSums(rows, rule.maxLags + 1, size);

/** (XᵀX)⁻¹ of the design's kept columns, in its order: R⁻¹D⁻¹R⁻ᵀ. */
export function inverseNormal(design: number[][], withConstant: boolean): number[][] {
  const { squaredLengths, r } = orthogonalise(design, withConstant);
  const diagonal = squaredLengths.map((length, j) => squaredLengths.map((_, l) => (j === l ? 1 / length : 0)));
  return congruent(unitUpperInverse(r), diagonal);
}

/** The covariance in doubles, as the scores in the basis' coordinates give it. */
function floatingScoreCovariance({ basis, squaredLengths, r }: Orthogonalised, residuals: readonly number[], rule: ScoreRule, scale: number): Read<number[][]> {
  const read = middleOf(scoresOf(basis, squaredLengths, residuals), rule, basis.length);
  if (isSpreadsheetErrorValue(read)) return read;
  return congruent(unitUpperInverse(r), read.middle).map((row) => row.map((value) => value * (read.factor * scale)));
}

/** The covariance from the exact scores' group or run sums. */
function exactScoreCovariance(
  { exact, factors, coefficients }: ExactScoreInputs,
  rule: ScoreRule,
  { size, scale }: { size: number; scale: number },
): Read<{ covariance: number[][]; wald: ExactWald }> {
  const unscaled = sumsFactor(rule, factors.integers.length, size);
  if (isSpreadsheetErrorValue(unscaled)) return unscaled;
  const factor = unscaled * scale;
  const sums = exactSums(designRows(exact, factors), rule, exact.weighted.length);
  const numerators = coefficientNumerators(exact, sums);
  const scores = roundedScores(numerators);
  const span = rule.kind === "cluster" ? () => ({ rows: sums.rows, gram: exact.gram }) : observationSpan(exact, factors.integers);
  return {
    covariance: weightedGram(scores, unitWeights(scores.length), size, factor),
    wald: { numerators, weights: null, factor, coefficients, span, sums: { ...sums, gram: exact.gram } },
  };
}

/** The covariance of the kept coefficients, in the design's order, times `scale`; no residual degrees of freedom is
 *  #NUM!, as HC's. From the exact scores where `source` allows them and the design is within their work budget, `scale`
 *  then taken into the exact sums before they round, else in doubles. */
export function scoreCovariance(
  design: number[][],
  residuals: readonly number[],
  withConstant: boolean,
  rule: ScoreRule,
  source: ScoreSource = GIVEN_RESIDUALS,
  scale = 1,
): Read<number[][]> {
  const fit = orthogonalise(design, withConstant);
  if (residuals.length - fit.basis.length <= 0) return NUM_ERROR;
  const sumRows = rule.kind === "cluster" ? rule.count : residuals.length + rule.maxLags;
  const doubles = floatingScoreCovariance(fit, residuals, rule, scale);
  const inputs = exactScoreInputs({ design, kept: fit.kept, residuals, source }, sumRows);
  if (isSpreadsheetErrorValue(doubles)) return doubles;
  if (inputs === null) return withRobustDoubles(doubles, sourceRankBound(design, fit.kept, source));
  const exact = exactScoreCovariance(inputs, rule, { size: fit.basis.length, scale });
  return isSpreadsheetErrorValue(exact) ? exact : withWaldCovariance(exact.covariance, doubles, exact.wald);
}
