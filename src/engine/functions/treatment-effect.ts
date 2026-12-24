/**
 * TREATMENT.EFFECT and PROPENSITY: not Excel or Google Sheets functions; statsmodels' TreatmentEffect, the average
 * effect of a 0/1 treatment on y under conditional independence given the covariates, by IPW, RA, AIPW or IPWRA, and
 * the propensity scores it weights by. y (PROPENSITY's treat) and covariates are read as OLS reads known_y and known_x;
 * the rules live in treatment-effect-math.ts.
 */

import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { labelledRows } from "./econometric-table-math";
import { isOversizedTable, regressionData, type TableRead } from "./linest-math";
import { fitTablesOf, laidOutFit, tableRead, type FitGrids } from "./linest";
import { NORMAL_HEADER } from "./ols-math";
import { isBinaryOutcome } from "./logit-math";
import { scaledInference } from "./treatment-effect-inference-math";
import { propensityScores, treatmentEffect, type TreatmentData, type TreatmentEffect } from "./treatment-effect-math";
import { METHODS, PARTS, type Method, type Part } from "./treatment-effect-weights-math";
import type { Read } from "./table-args";
import { wordArg } from "./wordArg";

const [Y_AT, TREAT_AT, COVARIATES_AT, METHOD_AT, PART_AT] = [0, 1, 2, 3, 4];
const [SCORED_TREAT_AT, SCORED_COVARIATES_AT] = [0, 1];

/** The y (or treat) and covariates at `yAt` and `xAt`, laid out as OLS lays out known_y and known_x. */
const fitAt = (args: string[], context: FunctionContext, yAt: number, xAt: number): Read<FitGrids> =>
  laidOutFit(fitTablesOf(requiredArg(context, args, yAt), requiredArg(context, args, xAt), context));

/** treat, in y's own shape (#N/A otherwise, as a table too large to lay out never is), each cell a number (#VALUE!
 *  otherwise) and 0 or 1 with both (#NUM!). */
function treatmentsOf(grid: TableRead, yGrid: CellValue[][]): Read<number[]> {
  if (isOversizedTable(grid)) return NA_ERROR;
  const sameShape = grid.length === yGrid.length && grid.every((row, i) => row.length === (yGrid[i]?.length ?? 0));
  if (!sameShape) return NA_ERROR;
  const cells = grid.flat();
  if (!cells.every(isRangeNumber)) return VALUE_ERROR;
  const ts = cells.map(toNumber);
  return isBinaryOutcome(ts) ? ts : NUM_ERROR;
}

/** y and the covariates, read together as OLS reads them (their errors first), then treat. */
function dataOf(args: string[], context: FunctionContext): Read<TreatmentData> {
  const grids = fitAt(args, context, Y_AT, COVARIATES_AT);
  if (isSpreadsheetErrorValue(grids)) return grids;
  const read = regressionData(grids.yGrid, grids.xGrid);
  if (isSpreadsheetErrorValue(read)) return read;
  const ts = treatmentsOf(tableRead(requiredArg(context, args, TREAT_AT), context), grids.yGrid);
  return isSpreadsheetErrorValue(ts) ? ts : { ys: read.ys, ts, columns: read.columns };
}

/** method and part; AIPW has an ATE only, as statsmodels' aipw. */
function choiceOf(args: string[], context: FunctionContext): Read<{ method: Method; part: Part }> {
  const method = wordArg(args, context, METHOD_AT, METHODS, "aipw");
  if (isSpreadsheetErrorValue(method)) return method;
  const part = wordArg(args, context, PART_AT, PARTS, "ate");
  if (isSpreadsheetErrorValue(part)) return part;
  return method === "aipw" && part !== "ate" ? VALUE_ERROR : { method, part };
}

/** The effect, POM0 and POM1 rows, each with its standard error, z, p and interval; #NUM! when one is not finite. */
function effectRows(part: Part, { estimates, errors }: TreatmentEffect): Read<CellValue[][]> {
  const names = [part.toUpperCase(), "POM0", "POM1"];
  const rows = estimates.map((estimate, at) => scaledInference(estimate, errors[at] ?? { mantissa: 0, exponent: 0 }));
  const failed = rows.find(isSpreadsheetErrorValue);
  return failed ?? rows.map((row, at) => [names[at] ?? "", ...(isSpreadsheetErrorValue(row) ? [] : row)]);
}

// TREATMENT.EFFECT(y, treat, covariates, [method], [part])
const treatmentEffectHandler: FunctionHandler = (args, context) => {
  const data = dataOf(args, context);
  if (isSpreadsheetErrorValue(data)) return data;
  const choice = choiceOf(args, context);
  if (isSpreadsheetErrorValue(choice)) return choice;
  const fit = treatmentEffect(data, choice.method, choice.part);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const rows = effectRows(choice.part, fit);
  if (isSpreadsheetErrorValue(rows)) return rows;
  return [["", ...NORMAL_HEADER], ...rows, ...labelledRows([["No. Observations", data.ys.length]])];
};

// PROPENSITY(treat, covariates): treat and the covariates read as OLS reads known_y and known_x, laid out as treat.
const propensityHandler: FunctionHandler = (args, context) => {
  const grids = fitAt(args, context, SCORED_TREAT_AT, SCORED_COVARIATES_AT);
  if (isSpreadsheetErrorValue(grids)) return grids;
  const treatGrid = grids.yGrid;
  const read = regressionData(treatGrid, grids.xGrid);
  if (isSpreadsheetErrorValue(read)) return read;
  if (!isBinaryOutcome(read.ys)) return NUM_ERROR;
  const scores = propensityScores(read.ys, read.columns);
  if (isSpreadsheetErrorValue(scores)) return scores;
  const width = treatGrid[0]?.length ?? 0;
  return treatGrid.map((_, row) => scores.slice(row * width, (row + 1) * width));
};

functionRegistry.register({
  name: "PROPENSITY",
  handler: propensityHandler,
  minArgs: 2,
  maxArgs: 2,
  category: "Statistical",
  spills: true,
  description:
    "Each row's propensity score: the probability of treat = 1 the logistic regression of the 0/1 treat on a constant and the covariates gives there, the fit TREATMENT.EFFECT weights by, laid out as treat; spills (not an Excel function)",
  examples: ["PROPENSITY(C2:C500, D2:F500)"],
});

functionRegistry.register({
  name: "TREATMENT.EFFECT",
  handler: treatmentEffectHandler,
  minArgs: 3,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'The average effect of a 0/1 treat on y given the covariates, as statsmodels\' TreatmentEffect: method "aipw" (the default), "ipw", "ra" or "ipwra", part "ate" (the default), "att" or "atc"; spills the effect, POM0 and POM1 with standard errors, z, p and 95% intervals from the stacked estimating equations, then the observations (not an Excel function)',
  examples: ["TREATMENT.EFFECT(B2:B500, C2:C500, D2:F500)", 'TREATMENT.EFFECT(B2:B500, C2:C500, D2:F500, "ipwra", "att")'],
});
