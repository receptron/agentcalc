/**
 * Cluster-robust and HAC (Newey-West) covariances of a least-squares fit, as statsmodels' `cov_cluster`
 * and `cov_hac`: (XᵀX)⁻¹ S (XᵀX)⁻¹ with S built from the scores xᵢeᵢ. Cluster sums the scores within
 * each group and adds their outer products, times G/(G − 1)·(n − 1)/(n − k); HAC adds to Σ sᵢsᵢᵀ each
 * lag's cross products weighted by the Bartlett kernel 1 − l/(L + 1), times n/(n − k) when corrected.
 * S is the Gram matrix of rows score-rows-math.ts forms: HAC's lag products are the overlaps of runs of L + 1
 * neighbours, each run's outer product over L + 1.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { orthogonalise, unitUpperInverse } from "./linest-math";
import { congruent } from "./robust-covariance-math";
import { coefficientScores, designRows, exactDesign, type DesignSums } from "./exact-scores-math";
import { groupSums, weightedGram, windowSums } from "./score-rows-math";

type Read<T> = T | SpreadsheetError;

/** Cluster's groups, each observation's group as an index from 0 to count − 1, and whether statsmodels'
 *  G/(G − 1)·(n − 1)/(n − k) multiplies it (unless false, as linearmodels leaves it); or HAC's maxlags
 *  and whether n/(n − k) multiplies it. */
export type ScoreRule =
  { kind: "cluster"; groups: readonly number[]; count: number; corrected?: boolean } | { kind: "hac"; maxLags: number; corrected: boolean };

/** The rows whose outer products, summed and times `factor`, are the middle of the sandwich: cluster's group sums, or
 *  HAC's sums over every run of up to L + 1 neighbours, the ends' shorter runs included. A pair l apart shares L + 1 − l
 *  runs, so over L + 1 that is the Bartlett kernel. One group is #DIV/0!, maxlags at least n #NUM!. */
function middleSums(rows: DesignSums, rule: ScoreRule, size: number): Read<{ sums: DesignSums; factor: number }> {
  const n = rows.rows.length;
  const df = n - size;
  if (rule.kind === "cluster") {
    if (rule.count < 2) return DIV_ZERO_ERROR;
    const factor = rule.corrected === false ? 1 : (rule.count / (rule.count - 1)) * ((n - 1) / df);
    return { sums: groupSums(rows, rule.groups, rule.count, size), factor };
  }
  if (rule.maxLags >= n) return NUM_ERROR;
  return { sums: windowSums(rows, rule.maxLags + 1, size), factor: (rule.corrected ? n / df : 1) / (rule.maxLags + 1) };
}

/** (XᵀX)⁻¹ of the design's kept columns, in its order: R⁻¹D⁻¹R⁻ᵀ. */
export function inverseNormal(design: number[][], withConstant: boolean): number[][] {
  const { squaredLengths, r } = orthogonalise(design, withConstant);
  const diagonal = squaredLengths.map((length, j) => squaredLengths.map((_, l) => (j === l ? 1 / length : 0)));
  return congruent(unitUpperInverse(r), diagonal);
}

/** The covariance of the kept coefficients, in the design's order; no residual degrees of freedom is
 *  #NUM!, as HC's. */
export function scoreCovariance(design: number[][], residuals: readonly number[], withConstant: boolean, rule: ScoreRule): Read<number[][]> {
  const fit = orthogonalise(design, withConstant);
  if (residuals.length - fit.basis.length <= 0) return NUM_ERROR;
  const exact = exactDesign(design.filter((_, column) => fit.kept[column]));
  if (exact === null) return NUM_ERROR;
  const read = middleSums(designRows(exact, residuals), rule, fit.basis.length);
  if (isSpreadsheetErrorValue(read)) return read;
  const scores = coefficientScores(exact, read.sums);
  return weightedGram(
    scores,
    scores.map(() => 1),
    fit.basis.length,
    read.factor,
  );
}
