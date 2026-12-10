/**
 * The scores of a 0/1 actual against a probability or a score per row, as scikit-learn's
 * `sklearn.metrics` computes them: log loss, the Brier score, average precision, and the points of
 * the ROC and precision-recall curves. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { Label } from "./metric-pairs-math";

export const CURVES = ["roc", "pr"] as const;
export type Curve = (typeof CURVES)[number];

const ROC_HEADER = ["fpr", "tpr", "threshold"];
const PR_HEADER = ["precision", "recall", "threshold"];
/** Where scikit-learn writes a threshold of inf, or none at all. */
const NO_THRESHOLD = "";

type Binary = 0 | 1;
const isBinary = (label: Label): label is Binary => label === 0 || label === 1;
const mean = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0) / values.length;

/** The 0/1 labels and probabilities between 0 and 1: #VALUE! for another label, #NUM! for a probability outside [0, 1]. */
function probabilityPairs(actual: readonly Label[], probabilities: readonly number[]): Binary[] | SpreadsheetError {
  if (!actual.every(isBinary)) return VALUE_ERROR;
  return probabilities.every((p) => p >= 0 && p <= 1) ? [...actual] : NUM_ERROR;
}

/** log_loss's clipping, to machine epsilon from each end. */
const clipped = (p: number): number => Math.min(Math.max(p, Number.EPSILON), 1 - Number.EPSILON);

/** log_loss: the mean of −log of the probability given to the actual class; one class only is #DIV/0! (scikit-learn needs both). */
export function logLoss(actual: readonly Label[], probabilities: readonly number[]): number | SpreadsheetError {
  const labels = probabilityPairs(actual, probabilities);
  if (isSpreadsheetErrorValue(labels)) return labels;
  if (!labels.includes(0) || !labels.includes(1)) return DIV_ZERO_ERROR;
  return mean(labels.map((label, index) => -Math.log(clipped(label === 1 ? (probabilities[index] ?? 0) : 1 - (probabilities[index] ?? 0)))));
}

/** brier_score_loss: the mean squared difference of the probability and the 0/1 actual. */
export function brierScore(actual: readonly Label[], probabilities: readonly number[]): number | SpreadsheetError {
  const labels = probabilityPairs(actual, probabilities);
  if (isSpreadsheetErrorValue(labels)) return labels;
  return mean(labels.map((label, index) => (label - (probabilities[index] ?? 0)) ** 2));
}

interface CurveCounts {
  truePositives: number[];
  falsePositives: number[];
  thresholds: number[];
}

/** _binary_clf_curve: at each distinct score, highest first, the positives and negatives scoring at least it. */
function curveCounts(labels: readonly Binary[], scores: readonly number[]): CurveCounts {
  const order = scores.map((score, index) => ({ score, label: labels[index] ?? 0 })).toSorted((left, right) => right.score - left.score);
  const counts: CurveCounts = { truePositives: [], falsePositives: [], thresholds: [] };
  order.reduce((positives, { score, label }, index) => {
    const seen = positives + label;
    if (order[index + 1]?.score !== score) {
      counts.truePositives.push(seen);
      counts.falsePositives.push(index + 1 - seen);
      counts.thresholds.push(score);
    }
    return seen;
  }, 0);
  return counts;
}

const secondDifference = (values: readonly number[], at: number): number => (values[at + 1] ?? 0) - 2 * (values[at] ?? 0) + (values[at - 1] ?? 0);

/** roc_curve's drop_intermediate: keep the ends and every point where either count's slope changes. */
function cornerPoints(counts: CurveCounts): CurveCounts {
  const last = counts.thresholds.length - 1;
  const keep = (at: number): boolean =>
    at === 0 || at === last || secondDifference(counts.falsePositives, at) !== 0 || secondDifference(counts.truePositives, at) !== 0;
  const kept = <T>(values: readonly T[]): T[] => (last < 2 ? [...values] : values.filter((_, at) => keep(at)));
  return { truePositives: kept(counts.truePositives), falsePositives: kept(counts.falsePositives), thresholds: kept(counts.thresholds) };
}

/** The 0/1 labels with a positive and, for the ROC curve, a negative among them. */
function curveLabels(actual: readonly Label[], needsNegative: boolean): Binary[] | SpreadsheetError {
  if (!actual.every(isBinary)) return VALUE_ERROR;
  return actual.includes(1) && (!needsNegative || actual.includes(0)) ? [...actual] : DIV_ZERO_ERROR;
}

/** roc_curve: fpr, tpr and threshold from (0, 0) at a threshold of inf (written blank). */
function rocPoints(labels: readonly Binary[], scores: readonly number[]): CellValue[][] {
  const { truePositives, falsePositives, thresholds } = cornerPoints(curveCounts(labels, scores));
  const [positives, negatives] = [truePositives.at(-1) ?? 1, falsePositives.at(-1) ?? 1];
  const points = thresholds.map((threshold, at) => [(falsePositives[at] ?? 0) / negatives, (truePositives[at] ?? 0) / positives, threshold]);
  return [ROC_HEADER, [0, 0, NO_THRESHOLD], ...points];
}

/** precision_recall_curve's points, thresholds ascending, ending at precision 1 and recall 0 with no threshold. */
function precisionRecall(labels: readonly Binary[], scores: readonly number[]): number[][] {
  const { truePositives, falsePositives, thresholds } = curveCounts(labels, scores);
  const positives = truePositives.at(-1) ?? 1;
  const points = thresholds.map((threshold, at) => {
    const hits = truePositives[at] ?? 0;
    return [hits / (hits + (falsePositives[at] ?? 0)), hits / positives, threshold];
  });
  return points.toReversed();
}

/** CLASSIFICATION.CURVE: the curve's points under a header; no positive (or, for "roc", no negative) is #DIV/0!. */
export function classificationCurve(actual: readonly Label[], scores: readonly number[], curve: Curve): CellValue[][] | SpreadsheetError {
  const labels = curveLabels(actual, curve === "roc");
  if (isSpreadsheetErrorValue(labels)) return labels;
  if (curve === "roc") return rocPoints(labels, scores);
  return [PR_HEADER, ...precisionRecall(labels, scores), [1, 0, NO_THRESHOLD]];
}

/** average_precision_score: Σ (Rₙ − Rₙ₋₁) Pₙ over the precision-recall points; no positive is #DIV/0!. */
export function averagePrecision(actual: readonly Label[], scores: readonly number[]): number | SpreadsheetError {
  const labels = curveLabels(actual, false);
  if (isSpreadsheetErrorValue(labels)) return labels;
  const points = precisionRecall(labels, scores);
  return points.reduce((total, [precision = 0, recall = 0], at) => total + (recall - (points[at + 1]?.[1] ?? 0)) * precision, 0);
}
