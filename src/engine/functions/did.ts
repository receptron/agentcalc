/**
 * DID: not an Excel or Google Sheets function; pyfixest's difference in differences, `feols("y ~ treated*post + x")`,
 * or with event_time a common-adoption event study. Ranges are read as PANELOLS reads them; the rules live in
 * did-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { didSummary, isBinary, type DidData } from "./did-math";
import { columnsAt, labelsAt, yAt, type Shape } from "./econometrics";
import type { PanelCovariance } from "./full-rank-fit-math";
import { isLeftOut, type Read } from "./table-args";

const [TREATED_AT, POST_AT, COVARIATES_AT, CLUSTER_AT, EVENT_TIME_AT] = [1, 2, 3, 4, 5];

/** The one column at `at`, as tall as y; a range of another width is #VALUE!. */
function columnAt(args: string[], context: FunctionContext, at: number, shape: Shape): Read<number[]> {
  const read = columnsAt(args, context, at, shape, "", VALUE_ERROR);
  if (isSpreadsheetErrorValue(read)) return read;
  return read.columns.length === 1 ? (read.columns[0] ?? []) : VALUE_ERROR;
}

/** The 0/1 column at `at`: a value other than 0 or 1 is #NUM!, answered before any later argument is read. */
function binaryAt(args: string[], context: FunctionContext, at: number, shape: Shape): Read<number[]> {
  const column = columnAt(args, context, at, shape);
  return isSpreadsheetErrorValue(column) || isBinary(column) ? column : NUM_ERROR;
}

/** iid errors, or CRV1 by the cluster column when one is given (one cluster is #DIV/0!). */
function covarianceOf(args: string[], context: FunctionContext, shape: Shape): Read<PanelCovariance> {
  if (isLeftOut(args, CLUSTER_AT)) return { kind: "unadjusted" };
  const labels = labelsAt(args, context, CLUSTER_AT, shape);
  if (isSpreadsheetErrorValue(labels)) return labels;
  return labels.count < 2 ? DIV_ZERO_ERROR : { kind: "clustered", ...labels };
}

/** y, treated, post and the covariates, each read only once those before it have been read without an error. */
function dataOf(args: string[], context: FunctionContext): Read<{ data: Omit<DidData, "eventTimes">; shape: Shape }> {
  const y = yAt(args, context, false);
  if (isSpreadsheetErrorValue(y)) return y;
  const treated = binaryAt(args, context, TREATED_AT, y.shape);
  if (isSpreadsheetErrorValue(treated)) return treated;
  const post = binaryAt(args, context, POST_AT, y.shape);
  if (isSpreadsheetErrorValue(post)) return post;
  const covariates = columnsAt(args, context, COVARIATES_AT, y.shape, "x");
  if (isSpreadsheetErrorValue(covariates)) return covariates;
  return { data: { ys: y.ys, treated, post, covariates: covariates.columns, names: covariates.names }, shape: y.shape };
}

// DID(y, treated, post, [covariates], [cluster], [event_time]): the arguments read in order, the first that fails
// answering.
const didHandler: FunctionHandler = (args, context) => {
  const read = dataOf(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const type = covarianceOf(args, context, read.shape);
  if (isSpreadsheetErrorValue(type)) return type;
  const eventTimes = isLeftOut(args, EVENT_TIME_AT) ? null : columnAt(args, context, EVENT_TIME_AT, read.shape);
  return isSpreadsheetErrorValue(eventTimes) ? eventTimes : didSummary({ ...read.data, eventTimes }, type);
};

functionRegistry.register({
  name: "DID",
  handler: didHandler,
  minArgs: 3,
  maxArgs: 6,
  category: "Statistical",
  spills: true,
  description:
    'Difference in differences as pyfixest\'s feols("y ~ treated*post + x"): each coefficient (const, treated, post, treated:post — the estimate — then the covariates) with its standard error, t, p and 95% interval, then the observations, residual degrees of freedom and clusters; iid errors, or CRV1 by a cluster column; with event_time (a whole relative period on every row) a common-adoption event study against period -1; spills (not an Excel function)',
  examples: ["DID(B2:B500, C2:C500, D2:D500)", "DID(B2:B500, C2:C500, D2:D500, E2:F500, A2:A500)", "DID(B2:B500, C2:C500, D2:D500, , A2:A500, G2:G500)"],
});
