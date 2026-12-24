/**
 * Cluster-robust and HAC (Newey-West) covariances of a least-squares fit, as statsmodels' `cov_cluster`
 * and `cov_hac`: (XᵀX)⁻¹ S (XᵀX)⁻¹ with S built from the scores xᵢeᵢ. Cluster sums the scores within
 * each group and adds their outer products, times G/(G − 1)·(n − 1)/(n − k); HAC adds to Σ sᵢsᵢᵀ each
 * lag's cross products weighted by the Bartlett kernel 1 − l/(L + 1), times n/(n − k) when corrected.
 * Cluster's group sums and HAC's window sums are formed in LINEST's orthogonal basis, as the data cancel there,
 * then taken into the coefficients' coordinates, so S is a sum of squares there: HAC's lag products are the overlaps
 * of windows of L + 1 neighbours, each window's outer product over L + 1.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { orthogonalise, unitUpperInverse } from "./linest-math";
import { exactPartials } from "./exact-sum-math";
import { basisScores, congruent, partialsIntoCoefficients, scaledGram } from "./robust-covariance-math";

type Read<T> = T | SpreadsheetError;

/** Cluster's groups, each observation's group as an index from 0 to count − 1, and whether statsmodels'
 *  G/(G − 1)·(n − 1)/(n − k) multiplies it (unless false, as linearmodels leaves it); or HAC's maxlags
 *  and whether n/(n − k) multiplies it. */
export type ScoreRule =
  { kind: "cluster"; groups: readonly number[]; count: number; corrected?: boolean } | { kind: "hac"; maxLags: number; corrected: boolean };

/** Each coordinate's exact sum over the scores, as its partials. */
const sumPartials = (scores: readonly number[][], size: number): number[][] =>
  Array.from({ length: size }, (_, j) => exactPartials(scores.map((score) => score[j] ?? 0)));

/** The scores summed within each group. */
function groupSums(scores: readonly number[][], groups: readonly number[], count: number, size: number): number[][][] {
  const members = Array.from({ length: count }, (): number[][] => []);
  scores.forEach((score, row) => members[groups[row] ?? 0]?.push(score));
  return members.map((group) => sumPartials(group, size));
}

/** The scores summed over every run of up to L + 1 neighbours that holds one, the ends' shorter runs included: a
 *  pair l apart shares L + 1 − l of them, so their outer products over L + 1 weigh it by the Bartlett kernel. */
const windowSums = (scores: readonly number[][], maxLags: number, size: number): number[][][] =>
  Array.from({ length: scores.length + maxLags }, (_, end) => sumPartials(scores.slice(Math.max(0, end - maxLags), end + 1), size));

/** The rows, each coordinate an exact sum, whose outer products, summed and times `factor`, are the middle of the sandwich: one group is
 *  #DIV/0!, maxlags at least n #NUM!. */
function middleRows(scores: readonly number[][], rule: ScoreRule, size: number): Read<{ rows: number[][][]; factor: number }> {
  const n = scores.length;
  const df = n - size;
  if (rule.kind === "cluster") {
    if (rule.count < 2) return DIV_ZERO_ERROR;
    const factor = rule.corrected === false ? 1 : (rule.count / (rule.count - 1)) * ((n - 1) / df);
    return { rows: groupSums(scores, rule.groups, rule.count, size), factor };
  }
  if (rule.maxLags >= n) return NUM_ERROR;
  return { rows: windowSums(scores, rule.maxLags, size), factor: (rule.corrected ? n / df : 1) / (rule.maxLags + 1) };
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
  const read = middleRows(basisScores(fit, residuals), rule, fit.basis.length);
  if (isSpreadsheetErrorValue(read)) return read;
  return scaledGram(partialsIntoCoefficients(fit.r, read.rows), fit.basis.length, read.factor);
}
