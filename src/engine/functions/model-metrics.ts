/**
 * CONFUSION.MATRIX, CLASSIFICATION.SCORE, COHEN.KAPPA, ROC.AUC, AVERAGE.PRECISION, CLASSIFICATION.CURVE,
 * LOG.LOSS, BRIER.SCORE and REGRESSION.SCORE: not Excel or Google Sheets functions; scikit-learn's
 * model evaluation metrics over an actual and a predicted list paired by position. The rules live in
 * metric-pairs-math.ts, classification-metrics-math.ts, multiclass-metrics-math.ts,
 * probability-metrics-math.ts and regression-metrics-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { classificationScore, CLASSIFICATION_METRICS, confusionMatrix, DEFAULT_CLASSIFICATION_METRIC, rocAuc } from "./classification-metrics-math";
import { AVERAGES, cohenKappa, KAPPA_WEIGHTS } from "./multiclass-metrics-math";
import { averagePrecision, brierScore, classificationCurve, CURVES, logLoss } from "./probability-metrics-math";
import { labelsOf, metricPairs, numbersOf, type Label } from "./metric-pairs-math";
import { finiteCell } from "./series-transforms-math";
import { DEFAULT_REGRESSION_METRIC, REGRESSION_METRICS, regressionScore } from "./regression-metrics-math";
import { cellGrid } from "./table-args";
import { wordArg } from "./wordArg";

const METRIC_AT = 2;
const AVERAGE_AT = 3;

type Read<T> = T | SpreadsheetError;

/** The two lists' pairs, each side read by `read`. */
function readPairs<A, P>(
  args: string[],
  context: FunctionContext,
  readActual: (cells: CellValue[]) => Read<A>,
  readPredicted: (cells: CellValue[]) => Read<P>,
): Read<{ actual: A; predicted: P }> {
  const pairs = metricPairs(cellGrid(args, context, 0).flat(), cellGrid(args, context, 1).flat());
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const actual = readActual(pairs.actual);
  if (isSpreadsheetErrorValue(actual)) return actual;
  const predicted = readPredicted(pairs.predicted);
  return isSpreadsheetErrorValue(predicted) ? predicted : { actual, predicted };
}

const labelPairs = (args: string[], context: FunctionContext): Read<{ actual: Label[]; predicted: Label[] }> => readPairs(args, context, labelsOf, labelsOf);

// CONFUSION.MATRIX(actual, predicted)
const confusionHandler: FunctionHandler = (args, context) => {
  const pairs = labelPairs(args, context);
  return isSpreadsheetErrorValue(pairs) ? pairs : confusionMatrix(pairs.actual, pairs.predicted);
};

// CLASSIFICATION.SCORE(actual, predicted, [metric], [average])
const classificationHandler: FunctionHandler = (args, context) => {
  const metric = wordArg(args, context, METRIC_AT, CLASSIFICATION_METRICS, DEFAULT_CLASSIFICATION_METRIC);
  if (isSpreadsheetErrorValue(metric)) return metric;
  const average = wordArg(args, context, AVERAGE_AT, AVERAGES, "binary");
  if (isSpreadsheetErrorValue(average)) return average;
  const pairs = labelPairs(args, context);
  return isSpreadsheetErrorValue(pairs) ? pairs : classificationScore(pairs.actual, pairs.predicted, metric, average);
};

// COHEN.KAPPA(rater1, rater2, [weights])
const kappaHandler: FunctionHandler = (args, context) => {
  const weights = wordArg(args, context, METRIC_AT, KAPPA_WEIGHTS, "none");
  if (isSpreadsheetErrorValue(weights)) return weights;
  const pairs = labelPairs(args, context);
  const counts = isSpreadsheetErrorValue(pairs) ? pairs : confusionMatrix(pairs.actual, pairs.predicted);
  return isSpreadsheetErrorValue(counts) ? counts : cohenKappa(counts, weights);
};

type ScoreRule = (actual: Label[], scores: number[]) => FormulaValue | SpreadsheetError;

/** A metric of labels against numbers: probabilities or scores. */
const overScores =
  (rule: ScoreRule): FunctionHandler =>
  (args, context) => {
    const pairs = readPairs(args, context, labelsOf, numbersOf);
    return isSpreadsheetErrorValue(pairs) ? pairs : rule(pairs.actual, pairs.predicted);
  };

// CLASSIFICATION.CURVE(actual, scores, ["roc"|"pr"])
const curveHandler: FunctionHandler = (args, context) => {
  const curve = wordArg(args, context, METRIC_AT, CURVES, "roc");
  return isSpreadsheetErrorValue(curve) ? curve : overScores((actual, scores) => classificationCurve(actual, scores, curve))(args, context);
};

// REGRESSION.SCORE(actual, predicted, [metric])
const regressionHandler: FunctionHandler = (args, context) => {
  const metric = wordArg(args, context, METRIC_AT, REGRESSION_METRICS, DEFAULT_REGRESSION_METRIC);
  if (isSpreadsheetErrorValue(metric)) return metric;
  const pairs = readPairs(args, context, numbersOf, numbersOf);
  return isSpreadsheetErrorValue(pairs) ? pairs : finiteCell(regressionScore(pairs.actual, pairs.predicted, metric));
};

const PAIRING =
  "actual and predicted are paired by position (lists of different lengths are #N/A), a pair with a blank cell left out, an error cell the answer, and no pair #CALC!";

[
  {
    name: "CONFUSION.MATRIX",
    handler: confusionHandler,
    minArgs: 2,
    maxArgs: 2,
    description: `scikit-learn's confusion_matrix: the count of each actual label (a row) against each predicted label (a column), the labels of both sorted as SORT sorts them, text without regard to case and TRUE/FALSE as 1/0; ${PAIRING}; spills (not an Excel function)`,
    examples: ["CONFUSION.MATRIX(B2:B100, C2:C100)"],
    spills: true,
  },
  {
    name: "CLASSIFICATION.SCORE",
    handler: classificationHandler,
    minArgs: 2,
    maxArgs: 4,
    description: `scikit-learn's classification scores: "accuracy" (the default), "balanced_accuracy" (the mean recall of the actual classes), "mcc" (matthews_corrcoef, 0 where a side has one class), or "precision", "recall" or "f1"; for these an average: "binary" (the default: 0/1 labels only, 1 or TRUE positive, a zero denominator #DIV/0!), or over every class "macro", "weighted" (by actual count) or "micro", a class with a zero denominator scoring 0; another average is #VALUE! for every metric; ${PAIRING} (not an Excel function)`,
    examples: [
      "CLASSIFICATION.SCORE(B2:B100, C2:C100)",
      'CLASSIFICATION.SCORE(B2:B100, C2:C100, "f1")',
      'CLASSIFICATION.SCORE(B2:B100, C2:C100, "f1", "macro")',
    ],
  },
  {
    name: "COHEN.KAPPA",
    handler: kappaHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `scikit-learn's cohen_kappa_score: the agreement of two raters beyond chance, any labels; weights "none" (the default), "linear" or "quadratic" by the distance between the labels' places in sorted order; one label only is #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ["COHEN.KAPPA(B2:B100, C2:C100)", 'COHEN.KAPPA(B2:B100, C2:C100, "quadratic")'],
  },
  {
    name: "ROC.AUC",
    handler: overScores(rocAuc),
    minArgs: 2,
    maxArgs: 2,
    description: `scikit-learn's roc_auc_score of a 0/1 actual (TRUE/FALSE as 1/0) and numeric scores: the chance a positive outscores a negative, ties counted half; one class only is #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ["ROC.AUC(B2:B100, LOGIT.PREDICT(B2:B100, C2:E100))"],
  },
  {
    name: "AVERAGE.PRECISION",
    handler: overScores(averagePrecision),
    minArgs: 2,
    maxArgs: 2,
    description: `scikit-learn's average_precision_score of a 0/1 actual and numeric scores: precision at each threshold weighted by the recall it adds; no positive is #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ["AVERAGE.PRECISION(B2:B100, C2:C100)"],
  },
  {
    name: "CLASSIFICATION.CURVE",
    handler: curveHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `scikit-learn's roc_curve ("roc", the default: fpr, tpr, threshold, thresholds descending from a first row of 0, 0 whose threshold of inf is blank, intermediate points dropped) or precision_recall_curve ("pr": precision, recall, threshold, thresholds ascending, a last row of 1, 0 with no threshold) of a 0/1 actual and numeric scores, under a header; no positive, or for "roc" no negative, is #DIV/0!; ${PAIRING}; spills (not an Excel function)`,
    examples: ["CLASSIFICATION.CURVE(B2:B100, C2:C100)", 'CLASSIFICATION.CURVE(B2:B100, C2:C100, "pr")'],
    spills: true,
  },
  {
    name: "LOG.LOSS",
    handler: overScores(logLoss),
    minArgs: 2,
    maxArgs: 2,
    description: `scikit-learn's log_loss of a 0/1 actual and the probability of 1: the mean of −LN of the probability given to the actual class, probabilities clipped to machine epsilon from 0 and 1; a probability outside 0..1 is #NUM!, one class only #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ["LOG.LOSS(B2:B100, C2:C100)"],
  },
  {
    name: "BRIER.SCORE",
    handler: overScores(brierScore),
    minArgs: 2,
    maxArgs: 2,
    description: `scikit-learn's brier_score_loss of a 0/1 actual and the probability of 1: the mean squared difference; a probability outside 0..1 is #NUM!; ${PAIRING} (not an Excel function)`,
    examples: ["BRIER.SCORE(B2:B100, C2:C100)"],
  },
  {
    name: "REGRESSION.SCORE",
    handler: regressionHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `scikit-learn's regression scores of numeric actual and predicted values: "r2" (the default, r2_score, 1 − residual over total sum of squares, unlike RSQ), "mae", "rmse" or "mape" (a fraction); a constant actual for r2 and an actual of 0 for mape are #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ['REGRESSION.SCORE(B2:B100, C2:C100, "rmse")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
