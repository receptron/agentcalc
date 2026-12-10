/**
 * The classification scores over any labels, from the confusion matrix (a row per actual label, a
 * column per predicted label, both sorted): precision, recall and F1 averaged over the classes,
 * balanced accuracy, Matthews' correlation and Cohen's kappa, as scikit-learn's `sklearn.metrics`
 * computes them with its defaults. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

export const AVERAGES = ["binary", "macro", "weighted", "micro"] as const;
export type Average = (typeof AVERAGES)[number];
export type ClassAverage = Exclude<Average, "binary">;
export type AveragedMetric = "precision" | "recall" | "f1";

export const KAPPA_WEIGHTS = ["none", "linear", "quadratic"] as const;
export type KappaWeights = (typeof KAPPA_WEIGHTS)[number];

interface ClassCounts {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const rowSums = (counts: readonly number[][]): number[] => counts.map(sum);
const columnSums = (counts: readonly number[][]): number[] => counts.map((_, column) => sum(counts.map((row) => row[column] ?? 0)));

/** Each class's true positives, false positives and false negatives. */
function classCounts(counts: readonly number[][]): ClassCounts[] {
  const [actual, predicted] = [rowSums(counts), columnSums(counts)];
  return counts.map((row, k) => {
    const truePositives = row[k] ?? 0;
    return { truePositives, falsePositives: (predicted[k] ?? 0) - truePositives, falseNegatives: (actual[k] ?? 0) - truePositives };
  });
}

/** A share whose denominator is 0 scores 0, scikit-learn's `zero_division` default. */
const share = (numerator: number, denominator: number): number => (denominator === 0 ? 0 : numerator / denominator);

const SCORES: Readonly<Record<AveragedMetric, (counts: ClassCounts) => number>> = {
  precision: ({ truePositives, falsePositives }) => share(truePositives, truePositives + falsePositives),
  recall: ({ truePositives, falseNegatives }) => share(truePositives, truePositives + falseNegatives),
  f1: ({ truePositives, falsePositives, falseNegatives }) => share(2 * truePositives, 2 * truePositives + falsePositives + falseNegatives),
};

/** The micro average: the metric over every class's counts summed. */
function microCounts(perClass: readonly ClassCounts[]): ClassCounts {
  return perClass.reduce(
    (total, counts) => ({
      truePositives: total.truePositives + counts.truePositives,
      falsePositives: total.falsePositives + counts.falsePositives,
      falseNegatives: total.falseNegatives + counts.falseNegatives,
    }),
    { truePositives: 0, falsePositives: 0, falseNegatives: 0 },
  );
}

/** precision_score / recall_score / f1_score with average "macro" (the plain mean over the classes),
 *  "weighted" (weighted by each class's actual count) or "micro" (over the summed counts). */
export function averagedScore(counts: readonly number[][], metric: AveragedMetric, average: ClassAverage): number {
  const perClass = classCounts(counts);
  const score = SCORES[metric];
  if (average === "micro") return score(microCounts(perClass));
  const scores = perClass.map(score);
  if (average === "macro") return sum(scores) / scores.length;
  const support = rowSums(counts);
  return sum(scores.map((value, k) => value * (support[k] ?? 0))) / sum(support);
}

/** balanced_accuracy_score: the mean recall of the classes that occur in actual. */
export function balancedAccuracy(counts: readonly number[][]): number {
  const support = rowSums(counts);
  const recalls = counts.flatMap((row, k) => ((support[k] ?? 0) > 0 ? [(row[k] ?? 0) / (support[k] ?? 1)] : []));
  return sum(recalls) / recalls.length;
}

/** matthews_corrcoef: (c·s − Σ pₖtₖ) / √((s² − Σ pₖ²)(s² − Σ tₖ²)), 0 when either side has one class. */
export function matthews(counts: readonly number[][]): number {
  const [actual, predicted] = [rowSums(counts), columnSums(counts)];
  const total = sum(actual);
  const correct = sum(counts.map((row, k) => row[k] ?? 0));
  const covariance = correct * total - sum(actual.map((count, k) => count * (predicted[k] ?? 0)));
  const predictedSpread = total ** 2 - sum(predicted.map((count) => count ** 2));
  const actualSpread = total ** 2 - sum(actual.map((count) => count ** 2));
  return predictedSpread * actualSpread === 0 ? 0 : covariance / Math.sqrt(actualSpread * predictedSpread);
}

const KAPPA_WEIGHT: Readonly<Record<KappaWeights, (i: number, j: number) => number>> = {
  none: (i, j) => (i === j ? 0 : 1),
  linear: (i, j) => Math.abs(i - j),
  quadratic: (i, j) => (i - j) ** 2,
};

/** cohen_kappa_score: 1 − Σ w·observed / Σ w·expected, the expected counts those of independent
 *  raters with the same margins; the weights by the distance between the labels' sorted places.
 *  No disagreement expected by chance (one label only): #DIV/0!, scikit-learn's NaN. */
export function cohenKappa(counts: readonly number[][], weights: KappaWeights): number | SpreadsheetError {
  const [actual, predicted] = [rowSums(counts), columnSums(counts)];
  const total = sum(actual);
  const weight = KAPPA_WEIGHT[weights];
  const weighted = (cell: (i: number, j: number) => number): number => sum(counts.map((row, i) => sum(row.map((_, j) => weight(i, j) * cell(i, j)))));
  const expected = weighted((i, j) => ((actual[i] ?? 0) * (predicted[j] ?? 0)) / total);
  if (expected === 0) return DIV_ZERO_ERROR;
  return 1 - weighted((i, j) => counts[i]?.[j] ?? 0) / expected;
}
