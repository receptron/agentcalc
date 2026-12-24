/**
 * Cluster-robust and HAC (Newey-West) covariances of a least-squares fit, as statsmodels' `cov_cluster`
 * and `cov_hac`: (XᵀX)⁻¹ S (XᵀX)⁻¹ with S built from the scores xᵢeᵢ. Cluster sums the scores within
 * each group and adds their outer products, times G/(G − 1)·(n − 1)/(n − k); HAC adds to Σ sᵢsᵢᵀ each
 * lag's cross products weighted by the Bartlett kernel 1 − l/(L + 1), times n/(n − k) when corrected.
 * S is the Gram matrix of the scores' group or run sums in the coefficients' coordinates, so a variance is a sum of
 * squares: HAC's lag products are the overlaps of runs of L + 1 neighbours, each run's outer product over L + 1. Where
 * the design can be read exactly within a work budget, the sums are exact (score-rows-math.ts) and only their
 * coordinates are rounded; otherwise they are summed in LINEST's orthogonal basis in doubles.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { orthogonalise, unitUpperInverse, type Orthogonalised } from "./linest-math";
import { congruent } from "./robust-covariance-math";
import {
  affordableExactDesign,
  coefficientScores,
  designRows,
  givenResiduals,
  refittedResiduals,
  type DesignSums,
  type ExactDesign,
  type ExactFactors,
} from "./exact-scores-math";
import { floatingGroupSums, floatingScores, floatingWindowSums, groupSums, scaledRows, unitWeights, weightedGram, windowSums } from "./score-rows-math";

type Read<T> = T | SpreadsheetError;

/** Cluster's groups, each observation's group as an index from 0 to count − 1, and whether statsmodels'
 *  G/(G − 1)·(n − 1)/(n − k) multiplies it (unless false, as linearmodels leaves it); or HAC's maxlags
 *  and whether n/(n − k) multiplies it. */
export type ScoreRule =
  { kind: "cluster"; groups: readonly number[]; count: number; corrected?: boolean } | { kind: "hac"; maxLags: number; corrected: boolean };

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

/** The same sums of rows in doubles, each summed exactly and rounded once. */
const floatingSums = (rows: readonly number[][], rule: ScoreRule, size: number): number[][] =>
  rule.kind === "cluster" ? floatingGroupSums(rows, rule.groups, rule.count, size) : floatingWindowSums(rows, rule.maxLags + 1, size);

/** (XᵀX)⁻¹ of the design's kept columns, in its order: R⁻¹D⁻¹R⁻ᵀ. */
export function inverseNormal(design: number[][], withConstant: boolean): number[][] {
  const { squaredLengths, r } = orthogonalise(design, withConstant);
  const diagonal = squaredLengths.map((length, j) => squaredLengths.map((_, l) => (j === l ? 1 / length : 0)));
  return congruent(unitUpperInverse(r), diagonal);
}

/** The covariance in doubles for a design too costly to read exactly: each score taken into the coefficients'
 *  coordinates, then summed there exactly, so a variance is still a sum of squares and cancelling scores cancel. */
function floatingScoreCovariance({ basis, squaredLengths, r }: Orthogonalised, residuals: readonly number[], rule: ScoreRule): Read<number[][]> {
  const factor = sumsFactor(rule, residuals.length, basis.length);
  if (isSpreadsheetErrorValue(factor)) return factor;
  const sums = floatingSums(floatingScores(basis, squaredLengths, residuals, unitUpperInverse(r)), rule, basis.length);
  return weightedGram(scaledRows(sums), unitWeights(sums.length), basis.length, factor);
}

/** The covariance from the exact scores' group or run sums: of the response's refitted residuals where it is given. */
function exactScoreCovariance(exact: ExactDesign, factors: ExactFactors, rule: ScoreRule, size: number): Read<number[][]> {
  const factor = sumsFactor(rule, factors.integers.length, size);
  if (isSpreadsheetErrorValue(factor)) return factor;
  const scores = coefficientScores(exact, exactSums(designRows(exact, factors), rule, size));
  return weightedGram(scores, unitWeights(scores.length), size, factor);
}

/** The covariance of the kept coefficients, in the design's order; no residual degrees of freedom is #NUM!, as HC's.
 *  `ys`, where given, is the response whose least-squares residuals on the design these are: its exact residuals then
 *  replace them, so scores the exact fit makes 0 are 0. */
export function scoreCovariance(
  design: number[][],
  residuals: readonly number[],
  withConstant: boolean,
  rule: ScoreRule,
  ys?: readonly number[],
): Read<number[][]> {
  const fit = orthogonalise(design, withConstant);
  if (residuals.length - fit.basis.length <= 0) return NUM_ERROR;
  const sumRows = rule.kind === "cluster" ? rule.count : residuals.length + rule.maxLags;
  const exact = affordableExactDesign(design, fit.kept, sumRows, ys ?? residuals, ys !== undefined);
  if (exact === null) return floatingScoreCovariance(fit, residuals, rule);
  return exactScoreCovariance(exact, ys === undefined ? givenResiduals(residuals) : refittedResiduals(exact, ys), rule, fit.basis.length);
}
