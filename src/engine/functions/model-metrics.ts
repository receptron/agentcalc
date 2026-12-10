/**
 * CONFUSION.MATRIX, CLASSIFICATION.SCORE, ROC.AUC and REGRESSION.SCORE: not Excel or Google Sheets
 * functions; scikit-learn's model evaluation metrics over an actual and a predicted list paired by
 * position. The rules live in metric-pairs-math.ts, classification-metrics-math.ts and
 * regression-metrics-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { classificationScore, CLASSIFICATION_METRICS, confusionMatrix, DEFAULT_CLASSIFICATION_METRIC, rocAuc } from "./classification-metrics-math";
import { labelsOf, metricPairs, numbersOf, type Label } from "./metric-pairs-math";
import { finiteCell } from "./series-transforms-math";
import { DEFAULT_REGRESSION_METRIC, REGRESSION_METRICS, regressionScore } from "./regression-metrics-math";
import { cellGrid } from "./table-args";
import { wordArg } from "./wordArg";

const METRIC_AT = 2;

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

// CLASSIFICATION.SCORE(actual, predicted, [metric])
const classificationHandler: FunctionHandler = (args, context) => {
  const metric = wordArg(args, context, METRIC_AT, CLASSIFICATION_METRICS, DEFAULT_CLASSIFICATION_METRIC);
  if (isSpreadsheetErrorValue(metric)) return metric;
  const pairs = labelPairs(args, context);
  return isSpreadsheetErrorValue(pairs) ? pairs : classificationScore(pairs.actual, pairs.predicted, metric);
};

// ROC.AUC(actual, scores)
const rocAucHandler: FunctionHandler = (args, context) => {
  const pairs = readPairs(args, context, labelsOf, numbersOf);
  return isSpreadsheetErrorValue(pairs) ? pairs : rocAuc(pairs.actual, pairs.predicted);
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
    maxArgs: 3,
    description: `scikit-learn's classification scores: "accuracy" (the default), or "precision", "recall" or "f1" with 1 (or TRUE) the positive class and 0/1 labels only; a zero denominator is #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ["CLASSIFICATION.SCORE(B2:B100, C2:C100)", 'CLASSIFICATION.SCORE(B2:B100, C2:C100, "f1")'],
  },
  {
    name: "ROC.AUC",
    handler: rocAucHandler,
    minArgs: 2,
    maxArgs: 2,
    description: `scikit-learn's roc_auc_score of a 0/1 actual (TRUE/FALSE as 1/0) and numeric scores: the chance a positive outscores a negative, ties counted half; one class only is #DIV/0!; ${PAIRING} (not an Excel function)`,
    examples: ["ROC.AUC(B2:B100, LOGIT.PREDICT(B2:B100, C2:E100))"],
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
