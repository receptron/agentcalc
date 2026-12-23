/**
 * ANOMALY.SCORE: not an Excel function; an anomaly score per row of a table's complete rows, scikit-learn's
 * LocalOutlierFactor or the Mahalanobis distance from the rows' mean. The rules live in lof-math.ts and
 * clustering-table-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { lofColumn, mahalanobisColumn } from "./clustering-table-math";
import { DEFAULT_NEIGHBORS } from "./lof-math";
import { completeRowsArg, isLeftOut, optionalNumberArg } from "./table-args";
import { wordFrom } from "./wordArg";

const [DATA_AT, METHOD_AT, NEIGHBORS_AT] = [0, 1, 2];
const METHODS: readonly ("lof" | "mahalanobis")[] = ["lof", "mahalanobis"];

// ANOMALY.SCORE(data, method, [k])
const anomalyHandler: FunctionHandler = (args, context) => {
  const data = completeRowsArg(args, context, DATA_AT);
  if (isSpreadsheetErrorValue(data)) return data;
  const method = wordFrom(context.evaluateFormula(requiredArg(context, args, METHOD_AT)), METHODS);
  if (isSpreadsheetErrorValue(method)) return method;
  if (method === "mahalanobis") return isLeftOut(args, NEIGHBORS_AT) ? mahalanobisColumn(data, data) : VALUE_ERROR;
  const neighbors = optionalNumberArg(args, context, NEIGHBORS_AT, DEFAULT_NEIGHBORS);
  return isSpreadsheetErrorValue(neighbors) ? neighbors : lofColumn(data, neighbors);
};

functionRegistry.register({
  name: "ANOMALY.SCORE",
  handler: anomalyHandler,
  minArgs: 2,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    'An anomaly score for each row holding a number in every column (a row with a blank, text or logical is left out and answered blank): "lof", the local outlier factor over k (default 20) nearest neighbours as scikit-learn\'s LocalOutlierFactor (near 1 inside a cluster, above 1 for an outlier; -negative_outlier_factor_), or "mahalanobis", the distance from the rows\' mean weighed by the inverse of their sample covariance, as MAHALANOBIS(data, data); spills a column beside the table (not an Excel function)',
  examples: ['ANOMALY.SCORE(B2:D100, "lof")', 'ANOMALY.SCORE(B2:D100, "lof", 10)', 'ANOMALY.SCORE(B2:D100, "mahalanobis")'],
});
