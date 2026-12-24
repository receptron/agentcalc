/**
 * POISSON.REG and WLS: not Excel or Google Sheets functions; statsmodels' Poisson GLM summary and its
 * weighted least squares summary, laid out as LOGIT and OLS lay theirs out. The arguments are read as
 * OLS reads them, weights as known_y; summary FALSE keeps only the header and coefficient rows. The
 * rules live in poisson-math.ts and wls-math.ts.
 */

import { isRangeNumber } from "../numericCoercion";
import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { gridArg } from "./linest";
import { logitDesign, zSummary, type LogitFit } from "./logit-math";
import { choiceAt, olsData, type OlsData } from "./ols";
import { olsSummary, withoutHeader } from "./ols-math";
import { nearOneExponent, scaleExponent } from "./pairScale";
import { fitPoisson, isCountOutcome, poissonRows } from "./poisson-math";
import { asRegressionFailure } from "./regressionFailure";
import type { CovarianceChoice } from "./robust-covariance-args";
import { booleanArg, type Read } from "./table-args";
import { isWeighting, weightedFit } from "./wls-math";

/** The summary flag at `at`, TRUE when left out, an error read as #VALUE! as OLS reads its flags. */
export const summaryArg = (args: string[], context: FunctionContext, at: number): boolean | SpreadsheetError =>
  asRegressionFailure(booleanArg(args, context, at, true));

/** The header row and the coefficient rows alone (`rows` of them) when summary is FALSE. */
export const shown = (table: CellValue[][], summary: boolean, rows: number): CellValue[][] => (summary ? table : table.slice(0, rows + 1));

export const coefficientCount = ({ names, withConstant }: OlsData): number => names.length + (withConstant ? 1 : 0);

/** The fit with every x at a power of two near 1, so it settles alike in any units; where that puts a count's
 *  information past the doubles' range, the fit at the columns' own scale, whose range differs. */
function poissonFit(read: OlsData): Read<ReturnType<typeof logitDesign> & { fit: LogitFit }> {
  return [nearOneExponent, scaleExponent].reduce<Read<ReturnType<typeof logitDesign> & { fit: LogitFit }>>((found, exponentOf) => {
    if (!isSpreadsheetErrorValue(found)) return found;
    const design = logitDesign(read.data.ys, read.data.columns, read.withConstant, exponentOf);
    const fit = fitPoisson(design.data);
    return isSpreadsheetErrorValue(fit) ? fit : { ...design, fit };
  }, NUM_ERROR);
}

// POISSON.REG(known_y, [known_x], [const], [has_header], [summary])
const poissonHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const summary = summaryArg(args, context, 4);
  if (isSpreadsheetErrorValue(summary)) return summary;
  if (!isCountOutcome(read.data.ys)) return NUM_ERROR;
  const fitted = poissonFit(read);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const { data, exponents, fit } = fitted;
  const table = zSummary({ fit, exponents, withConstant: read.withConstant, names: read.names }, read.yName, poissonRows(data, fit));
  return shown(table, summary, coefficientCount(read));
};

/** The weights at `at` (`written` where the caller has read them already), laid out as known_y and without its header
 *  when it has one: #REF! for another shape, #VALUE! for a cell that is not a number. */
export function weightsArg(args: string[], context: FunctionContext, read: OlsData, at = 2, written: CellValue[][] | null = null): number[] | SpreadsheetError {
  const [yGrid, wGrid] = [read.grids.yGrid, written ?? gridArg(requiredArg(context, args, at), context)];
  const hasHeader = read.hasHeader;
  const sameShape = wGrid.length === yGrid.length && wGrid.every((row, index) => row.length === (yGrid[index]?.length ?? 0));
  if (!sameShape) return REF_ERROR;
  const cells = (hasHeader ? withoutHeader(wGrid, null).yGrid : wGrid).flat();
  return cells.length === read.data.ys.length && cells.every(isRangeNumber) ? cells.map(toNumber) : VALUE_ERROR;
}

/** WLS's weights, summary flag and covariance, each error in that order. */
function wlsOptions(args: string[], context: FunctionContext, read: OlsData): Read<{ weights: number[]; summary: boolean; choice: CovarianceChoice }> {
  const weights = weightsArg(args, context, read);
  if (isSpreadsheetErrorValue(weights)) return weights;
  const summary = summaryArg(args, context, 5);
  if (isSpreadsheetErrorValue(summary)) return summary;
  const choice = choiceAt(args, context, read, 6);
  return isSpreadsheetErrorValue(choice) ? choice : { weights, summary, choice };
}

// WLS(known_y, [known_x], weights, [const], [has_header], [summary], [cov_type], [groups or use_correction])
const wlsHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, 4, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const options = wlsOptions(args, context, read);
  if (isSpreadsheetErrorValue(options)) return options;
  if (!isWeighting(options.weights)) return NUM_ERROR;
  const { robust, normal } = options.choice;
  const fit = { ...weightedFit(read.data, options.weights, read.withConstant, robust), yName: read.yName, names: read.names };
  return shown(olsSummary(normal ? { ...fit, normal } : fit), options.summary, coefficientCount(read));
};

[
  {
    name: "POISSON.REG",
    handler: poissonHandler,
    minArgs: 1,
    maxArgs: 5,
    description:
      "The Poisson regression (log link) summary statsmodels' GLM gives for counts: each coefficient (the constant first) with its standard error, z, p and 95% interval, then the log-likelihood, deviance, Pearson chi², pseudo r², observations and degrees of freedom; counts all 0, or data where a coefficient runs off to infinity, are #NUM!; summary FALSE keeps only the coefficients; spills (not an Excel function)",
    examples: ["POISSON.REG(B2:B100, C2:E100)", "POISSON.REG(B1:B100, C1:E100, TRUE, TRUE)"],
  },
  {
    name: "WLS",
    handler: wlsHandler,
    minArgs: 3,
    maxArgs: 8,
    description:
      'The weighted least squares summary statsmodels gives, laid out as OLS: each coefficient with its standard error, t, p and 95% interval, then r², adjusted r², F and its p, Durbin-Watson, the observations and residual degrees of freedom; weights laid out as known_y, at least 0; summary FALSE keeps only the coefficients; cov_type as OLS reads it ("HC0" to "HC3", "cluster" with a group column, "HAC:L"), on the weighted fit; spills (not an Excel function)',
    examples: [
      "WLS(B2:B100, C2:E100, F2:F100)",
      "WLS(B1:B100, C1:E100, F1:F100, TRUE, TRUE)",
      'WLS(B2:B100, C2:E100, F2:F100, TRUE, FALSE, TRUE, "cluster", A2:A100)',
    ],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
