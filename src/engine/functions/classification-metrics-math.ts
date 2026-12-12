/**
 * The classification metrics as scikit-learn's `sklearn.metrics` computes them: the confusion
 * matrix over sorted labels, accuracy, and precision, recall and F1 with 1 the positive class, and
 * ROC AUC with tied scores counted half. Pure.
 */

import { compareCellValues } from "../textComparison";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitsInSheet } from "../cellArray";
import { cellIdentity } from "./array-functions-math";
import type { Label } from "./metric-pairs-math";
import { averagedScore, balancedAccuracy, matthews, type AveragedMetric, type Average } from "./multiclass-metrics-math";

export const CLASSIFICATION_METRICS = ["accuracy", "precision", "recall", "f1", "balanced_accuracy", "mcc"] as const;
export type ClassificationMetric = (typeof CLASSIFICATION_METRICS)[number];
export const DEFAULT_CLASSIFICATION_METRIC: ClassificationMetric = "accuracy";

/** The distinct labels in SORT's order, text alike without regard to case. */
export function sortedLabels(labels: readonly Label[]): Label[] {
  const distinct = new Map(labels.map((label) => [cellIdentity(label), label]));
  return [...distinct.values()].toSorted(compareCellValues);
}

/** CONFUSION.MATRIX: counts with a row per actual label and a column per predicted label, both sorted; #NUM! past a sheet's size. */
export function confusionMatrix(actual: readonly Label[], predicted: readonly Label[]): number[][] | SpreadsheetError {
  const labels = sortedLabels([...actual, ...predicted]);
  if (!fitsInSheet(labels.length, labels.length)) return NUM_ERROR;
  const at = new Map(labels.map((label, index) => [cellIdentity(label), index]));
  const counts = labels.map(() => labels.map(() => 0));
  actual.forEach((label, index) => {
    const row = counts[at.get(cellIdentity(label)) ?? 0];
    const column = at.get(cellIdentity(predicted[index] ?? "")) ?? 0;
    if (row) row[column] = (row[column] ?? 0) + 1;
  });
  return counts;
}

interface BinaryCounts {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}

const isBinary = (label: Label): label is 0 | 1 => label === 0 || label === 1;

/** The counts of a 0/1 classification; #VALUE! for any other label. */
function binaryCounts(actual: readonly Label[], predicted: readonly Label[]): BinaryCounts | SpreadsheetError {
  if (!actual.every(isBinary) || !predicted.every(isBinary)) return VALUE_ERROR;
  const count = (wantActual: number, wantPredicted: number): number =>
    actual.filter((label, index) => label === wantActual && predicted[index] === wantPredicted).length;
  return { truePositives: count(1, 1), falsePositives: count(0, 1), falseNegatives: count(1, 0) };
}

const ratio = (numerator: number, denominator: number): number | SpreadsheetError => (denominator === 0 ? DIV_ZERO_ERROR : numerator / denominator);

const BINARY_SCORES: Readonly<Record<AveragedMetric, (counts: BinaryCounts) => number | SpreadsheetError>> = {
  precision: ({ truePositives, falsePositives }) => ratio(truePositives, truePositives + falsePositives),
  recall: ({ truePositives, falseNegatives }) => ratio(truePositives, truePositives + falseNegatives),
  f1: ({ truePositives, falsePositives, falseNegatives }) => ratio(2 * truePositives, 2 * truePositives + falsePositives + falseNegatives),
};

/** The share of pairs whose labels agree. */
const accuracy = (actual: readonly Label[], predicted: readonly Label[]): number =>
  actual.filter((label, index) => cellIdentity(label) === cellIdentity(predicted[index] ?? "")).length / actual.length;

const isAveraged = (metric: ClassificationMetric): metric is AveragedMetric => metric === "precision" || metric === "recall" || metric === "f1";

/** Precision, recall or F1: of the 0/1 labels with 1 positive ("binary"), or averaged over every class. */
function averagedClassScore(actual: readonly Label[], predicted: readonly Label[], metric: AveragedMetric, average: Average): number | SpreadsheetError {
  if (average === "binary") {
    const counts = binaryCounts(actual, predicted);
    return isSpreadsheetErrorValue(counts) ? counts : BINARY_SCORES[metric](counts);
  }
  const counts = confusionMatrix(actual, predicted);
  return isSpreadsheetErrorValue(counts) ? counts : averagedScore(counts, metric, average);
}

/** The scores over the whole confusion matrix, any labels. */
const MATRIX_SCORES = { balanced_accuracy: balancedAccuracy, mcc: matthews } as const;

/** CLASSIFICATION.SCORE: the metric over paired labels; #DIV/0! where a binary score's denominator is 0. */
export function classificationScore(
  actual: readonly Label[],
  predicted: readonly Label[],
  metric: ClassificationMetric,
  average: Average = "binary",
): number | SpreadsheetError {
  if (metric === "accuracy") return accuracy(actual, predicted);
  if (isAveraged(metric)) return averagedClassScore(actual, predicted, metric, average);
  const counts = confusionMatrix(actual, predicted);
  return isSpreadsheetErrorValue(counts) ? counts : MATRIX_SCORES[metric](counts);
}

interface ScoredLabel {
  score: number;
  label: 0 | 1;
}

/** The scored labels in runs of one score each, the scores ascending. */
function runsOfEqualScore(scored: readonly ScoredLabel[]): ScoredLabel[][] {
  const sorted = scored.toSorted((left, right) => left.score - right.score);
  return sorted.reduce<ScoredLabel[][]>((runs, item) => {
    const last = runs.at(-1);
    if (last?.[0]?.score === item.score) last.push(item);
    else runs.push([item]);
    return runs;
  }, []);
}

/** Twice the number of (positive, negative) pairs the scores order rightly, a tie counting half. */
function doubledWins(scored: readonly ScoredLabel[]): number {
  const tally = runsOfEqualScore(scored).reduce(
    (state, run) => {
      const positives = run.filter(({ label }) => label === 1).length;
      const negatives = run.length - positives;
      return { negativesBelow: state.negativesBelow + negatives, doubledWins: state.doubledWins + positives * (2 * state.negativesBelow + negatives) };
    },
    { negativesBelow: 0, doubledWins: 0 },
  );
  return tally.doubledWins;
}

/** ROC.AUC: the chance a positive outscores a negative, ties half; #VALUE! for a label other than 0 and 1, #DIV/0! with one class. */
export function rocAuc(actual: readonly Label[], scores: readonly number[]): number | SpreadsheetError {
  if (!actual.every(isBinary)) return VALUE_ERROR;
  const positives = actual.filter((label) => label === 1).length;
  const negatives = actual.length - positives;
  if (positives === 0 || negatives === 0) return DIV_ZERO_ERROR;
  return doubledWins(actual.map((label, index) => ({ score: scores[index] ?? 0, label }))) / (2 * positives * negatives);
}
