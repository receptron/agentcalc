/**
 * OLS, OLS.RESID and VIF: not Excel or Sheets functions; statsmodels' regression summary, its
 * residuals and the variance inflation factors, fitted by LINEST's own least squares (a collinear x
 * left out as LINEST leaves it), with robust (HC0–HC3, cluster or HAC) standard errors on request. The
 * rules live in ols-math.ts, robust-covariance-math.ts, cluster-hac-covariance-math.ts and vif-math.ts.
 */

import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression, isOversizedTable, linestTable, regressionData, type RegressionData, type TableRead } from "./linest-math";
import { fitGrids, tableRead, type FitGrids } from "./linest";
import type { ScoreSource } from "./exact-scores-math";
import { scaledRegression, unscaledFit, unscaledTable, type ScaledRegression } from "./linestScale";
import { influenceTable } from "./ols-influence-math";
import { defaultNames, olsSummary, withoutHeader, type OlsFit } from "./ols-math";
import { asRegressionFailure } from "./regressionFailure";
import { covarianceChoice, type CovarianceChoice } from "./robust-covariance-args";
import { designOf, robustLinestTable, unscaledDesign } from "./robust-covariance-math";
import { booleanArg } from "./table-args";
import { varianceInflation } from "./vif-math";

/** const or has_header, an error read as #VALUE!, as LINEST reads its flags. */
const flagArg = (args: string[], context: FunctionContext, index: number, fallback: boolean): boolean | SpreadsheetError =>
  asRegressionFailure(booleanArg(args, context, index, fallback));

export interface OlsData {
  data: RegressionData;
  withConstant: boolean;
  yName: CellValue;
  names: CellValue[];
  /** known_y and known_x as read, header included: what the readers after the fit's lay out from. */
  grids: FitGrids;
  hasHeader: boolean;
}

/** known_y, known_x (1, 2, 3, … when left out), const at `constAt` and, at `headerAt`, has_header. */
export function olsData(args: string[], context: FunctionContext, headerAt: number | null, constAt = 2): OlsData | SpreadsheetError {
  const hasHeader = headerAt === null ? false : flagArg(args, context, headerAt, false);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const grids = fitGrids(args, context, hasHeader);
  if (isSpreadsheetErrorValue(grids)) return grids;
  const read = hasHeader ? withoutHeader(grids.yGrid, grids.xGrid) : { ...grids, yName: "", names: null };
  const data = regressionData(read.yGrid, read.xGrid);
  if (isSpreadsheetErrorValue(data)) return data;
  const withConstant = flagArg(args, context, constAt, true);
  if (isSpreadsheetErrorValue(withConstant)) return withConstant;
  return { data, withConstant, yName: read.yName, names: read.names ?? defaultNames(data.columns.length), grids, hasHeader };
}

const NONROBUST: CovarianceChoice = { robust: null };

/** The exact scores' source: the design and y as given, each read at the power of two the fit scaled it by, so no value
 *  is lost to the scaling's underflow. */
const givenSource = (data: RegressionData, withConstant: boolean, scaled: ScaledRegression): ScoreSource => ({
  kind: "refit",
  ...unscaledDesign(data, withConstant, scaled),
  ys: data.ys,
  unitsPower: scaled.yExponent,
});

/** LINEST's fit with stats over the data, its standard errors and F from the chosen covariance (as
 *  they are when it is nonrobust), at the data's own scale. */
function olsFit({ data, withConstant, yName, names }: OlsData, choice: CovarianceChoice = NONROBUST): OlsFit {
  const scaled = scaledRegression(data);
  const fit = fitRegression(scaled.data, withConstant);
  const classic = linestTable(fit, scaled.data, true);
  const { robust, normal } = choice;
  const table = unscaledTable(
    robust ? robustLinestTable(classic, fit, designOf(scaled.data, withConstant), givenSource(data, withConstant, scaled), robust) : classic,
    scaled,
  );
  const summarised = { table, residuals: unscaledFit(fit, scaled).residuals, kept: fit.kept, withConstant, yName, names };
  return normal ? { ...summarised, normal } : summarised;
}

/** The covariance cov_type at `at` names over read's data. */
export const choiceAt = (args: string[], context: FunctionContext, read: OlsData, at: number): CovarianceChoice | SpreadsheetError =>
  covarianceChoice(args, context, { at, yGrid: read.grids.yGrid, hasHeader: read.hasHeader, count: read.data.ys.length });

// OLS(known_y, [known_x], [const], [has_header], [cov_type], [groups or use_correction])
const olsHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const choice = choiceAt(args, context, read, 4);
  return isSpreadsheetErrorValue(choice) ? choice : olsSummary(olsFit(read, choice));
};

// OLS.RESID(known_y, [known_x], [const]): each y less its fitted value, laid out as known_y.
const residualsHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, null);
  if (isSpreadsheetErrorValue(read)) return read;
  const { residuals } = olsFit(read);
  return read.data.byRows ? [residuals] : residuals.map((residual) => [residual]);
};

/** known_x's columns as numbers; a cell that is not a number, an error included, is #VALUE!, and a table too large to
 *  lay out #NUM!, the layout cap. */
function numberColumns(grid: TableRead): number[][] | SpreadsheetError {
  if (isOversizedTable(grid)) return NUM_ERROR;
  if (!grid.flat().every(isRangeNumber)) return VALUE_ERROR;
  return Array.from({ length: grid[0]?.length ?? 0 }, (_, column) => grid.map((row) => toNumber(row[column] ?? "")));
}

// OLS.INFLUENCE(known_y, [known_x], [const]): one row per observation under a header.
const influenceHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, null);
  return isSpreadsheetErrorValue(read) ? read : influenceTable(read.data, read.withConstant);
};

// VIF(known_x): one factor per column of known_x, in a row beneath them.
const vifHandler: FunctionHandler = (args, context) => {
  const columns = numberColumns(tableRead(requiredArg(context, args, 0), context));
  return isSpreadsheetErrorValue(columns) ? columns : [varianceInflation(columns)];
};

[
  {
    name: "OLS",
    handler: olsHandler,
    minArgs: 1,
    maxArgs: 6,
    description:
      'The regression summary statsmodels gives: each coefficient (the constant first) with its standard error, t, p and 95% interval, then r², adjusted r², F and its p, Durbin-Watson, the observations and residual degrees of freedom; names from the first row when has_header is TRUE; cov_type "HC0" to "HC3" gives robust standard errors, t, p, intervals and a Wald F; "cluster" with a group column (laid out as known_y) gives cluster-robust errors, "HAC:L" Newey-West errors with maxlags L (the next argument TRUE for use_correction), both tested by z as statsmodels; spills (not an Excel function)',
    examples: [
      "OLS(B2:B100, C2:E100)",
      "OLS(B1:B100, C1:E100, TRUE, TRUE)",
      'OLS(B2:B100, C2:E100, TRUE, FALSE, "HC3")',
      'OLS(B2:B500, C2:E500, TRUE, FALSE, "cluster", A2:A500)',
      'OLS(B2:B200, C2:C200, , , "HAC:4")',
    ],
  },
  {
    name: "OLS.RESID",
    handler: residualsHandler,
    minArgs: 1,
    maxArgs: 3,
    description: "Each y less the value the least-squares fit gives it, laid out as known_y; spills (not an Excel function)",
    examples: ["OLS.RESID(B2:B100, C2:E100)"],
  },
  {
    name: "OLS.INFLUENCE",
    handler: influenceHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Each observation's influence on the least-squares fit, as statsmodels' OLSInfluence summary_frame: a header row, then per observation Cook's distance, the internally studentized residual, the leverage, DFFITS from it, the externally studentized residual and DFFITS from that; spills (not an Excel function)",
    examples: ["OLS.INFLUENCE(B2:B100, C2:E100)"],
  },
  {
    name: "VIF",
    handler: vifHandler,
    minArgs: 1,
    maxArgs: 1,
    description: "Each column's variance inflation factor, 1 / (1 − R²) of it regressed on the other columns, as statsmodels; spills (not an Excel function)",
    examples: ["VIF(C2:E100)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
