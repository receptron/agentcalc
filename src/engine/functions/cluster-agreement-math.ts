/**
 * The agreement of two labellings of the same rows as scikit-learn's sklearn.metrics computes it from their
 * contingency table: adjusted_rand_score, mutual_info_score, normalized_mutual_info_score and
 * homogeneity_completeness_v_measure. Natural logarithms throughout. Pure.
 */

import type { LabelClasses } from "./label-classes-math";

export const AGREEMENT_METRICS = ["ari", "nmi", "mi", "homogeneity", "completeness", "v_measure"] as const;
export type AgreementMetric = (typeof AGREEMENT_METRICS)[number];

export const AVERAGE_METHODS = ["arithmetic", "geometric", "min", "max"] as const;
export type AverageMethod = (typeof AVERAGE_METHODS)[number];

/** A non-empty cell of the contingency table: a true class, a predicted class and the rows they share. */
interface Cell {
  row: number;
  column: number;
  count: number;
}

export interface Contingency {
  cells: Cell[];
  rowSizes: number[];
  columnSizes: number[];
  total: number;
}

/** The two labellings' contingency table, its empty cells left out. */
export function contingencyOf(truth: LabelClasses, predicted: LabelClasses): Contingency {
  const width = predicted.sizes.length;
  const cells = new Map<number, Cell>();
  truth.classes.forEach((row, index) => {
    const column = predicted.classes[index] ?? 0;
    const cell = cells.get(row * width + column) ?? { row, column, count: 0 };
    cells.set(row * width + column, { ...cell, count: cell.count + 1 });
  });
  return { cells: [...cells.values()], rowSizes: truth.sizes, columnSizes: predicted.sizes, total: truth.classes.length };
}

const sumOfSquares = (values: readonly number[]): bigint => values.reduce((sum, value) => sum + BigInt(value) ** 2n, 0n);

/** adjusted_rand_score from the pair counts, in exact integers as scikit-learn's Python integers; 1 on full agreement. */
export function adjustedRand({ cells, rowSizes, columnSizes, total }: Contingency): number {
  const n = BigInt(total);
  const agree = sumOfSquares(cells.map(({ count }) => count));
  const bothSame = agree - n;
  const onlyPredictedSame = sumOfSquares(columnSizes) - agree;
  const onlyTrueSame = sumOfSquares(rowSizes) - agree;
  const bothApart = n * n - onlyPredictedSame - onlyTrueSame - agree;
  if (onlyPredictedSame === 0n && onlyTrueSame === 0n) return 1;
  const numerator = bothSame * bothApart - onlyTrueSame * onlyPredictedSame;
  const denominator = (bothSame + onlyTrueSame) * (onlyTrueSame + bothApart) + (bothSame + onlyPredictedSame) * (onlyPredictedSame + bothApart);
  return (2 * Number(numerator)) / Number(denominator);
}

/** The entropy of a labelling from its class sizes; 0 for one class. */
export function entropyOf(sizes: readonly number[]): number {
  if (sizes.length <= 1) return 0;
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return -sizes.reduce((sum, size) => sum + (size / total) * (Math.log(size) - Math.log(total)), 0);
}

/** mutual_info_score: Σ pᵢⱼ·ln(n·nᵢⱼ / (aᵢ·bⱼ)) over the cells, never below 0; 0 when either side has one class. */
function mutualInformation({ cells, rowSizes, columnSizes, total }: Contingency): number {
  if (rowSizes.length === 1 || columnSizes.length === 1) return 0;
  const sum = cells.reduce((mi, { row, column, count }) => {
    const outer = (rowSizes[row] ?? 0) * (columnSizes[column] ?? 0);
    return mi + (count / total) * (Math.log(count) + Math.log(total) - Math.log(outer));
  }, 0);
  return Math.max(0, sum);
}

const AVERAGES: Readonly<Record<AverageMethod, (u: number, v: number) => number>> = {
  arithmetic: (u, v) => (u + v) / 2,
  geometric: (u, v) => Math.sqrt(u * v),
  min: Math.min,
  max: Math.max,
};

/** normalized_mutual_info_score: 1 when both sides have one class, 0 when the mutual information is 0. */
function normalizedMutualInformation(contingency: Contingency, average: AverageMethod): number {
  if (contingency.rowSizes.length === 1 && contingency.columnSizes.length === 1) return 1;
  const mi = mutualInformation(contingency);
  return mi === 0 ? 0 : mi / AVERAGES[average](entropyOf(contingency.rowSizes), entropyOf(contingency.columnSizes));
}

/** The mutual information over one side's entropy; 1 when that entropy is 0. */
const shareOf = (mi: number, entropy: number): number => (entropy === 0 ? 1 : mi / entropy);

/** homogeneity_completeness_v_measure (beta 1): the V-measure is 0 when homogeneity and completeness both are. */
function homogeneityCompleteness(contingency: Contingency): { homogeneity: number; completeness: number; v_measure: number } {
  const mi = mutualInformation(contingency);
  const homogeneity = shareOf(mi, entropyOf(contingency.rowSizes));
  const completeness = shareOf(mi, entropyOf(contingency.columnSizes));
  const sum = homogeneity + completeness;
  return { homogeneity, completeness, v_measure: sum === 0 ? 0 : (2 * homogeneity * completeness) / sum };
}

/** The agreement score `metric` names. */
export function agreementScore(truth: LabelClasses, predicted: LabelClasses, metric: AgreementMetric, average: AverageMethod): number {
  const contingency = contingencyOf(truth, predicted);
  if (metric === "ari") return adjustedRand(contingency);
  if (metric === "mi") return mutualInformation(contingency);
  if (metric === "nmi") return normalizedMutualInformation(contingency, average);
  return homogeneityCompleteness(contingency)[metric];
}
