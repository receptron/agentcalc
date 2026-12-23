/**
 * TREATMENT.EFFECT: not an Excel or Google Sheets function; statsmodels' TreatmentEffect, the average effect of a 0/1
 * treatment on y under conditional independence given the covariates, by IPW, RA, AIPW or IPWRA. y and covariates are
 * read as OLS reads known_y and known_x; the rules live in treatment-effect-math.ts.
 */

import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { coefficientTable, labelledRows } from "./econometric-table-math";
import { regressionData } from "./linest-math";
import { gridArg } from "./linest";
import { isBinaryOutcome } from "./logit-math";
import { treatmentEffect, type TreatmentData } from "./treatment-effect-math";
import { METHODS, PARTS, type Method, type Part } from "./treatment-effect-weights-math";
import type { Read } from "./table-args";
import { wordArg } from "./wordArg";

const [Y_AT, TREAT_AT, COVARIATES_AT, METHOD_AT, PART_AT] = [0, 1, 2, 3, 4];

const gridAt = (args: string[], context: FunctionContext, at: number): CellValue[][] => gridArg(requiredArg(context, args, at), context);

/** treat, in y's own shape (#N/A otherwise), each cell a number (#VALUE! otherwise) and 0 or 1 with both (#NUM!). */
function treatmentsOf(grid: CellValue[][], yGrid: CellValue[][]): Read<number[]> {
  const sameShape = grid.length === yGrid.length && grid.every((row, i) => row.length === (yGrid[i]?.length ?? 0));
  if (!sameShape) return NA_ERROR;
  const cells = grid.flat();
  if (!cells.every(isRangeNumber)) return VALUE_ERROR;
  const ts = cells.map(toNumber);
  return isBinaryOutcome(ts) ? ts : NUM_ERROR;
}

/** y, treat and the covariates, read in that order. */
function dataOf(args: string[], context: FunctionContext): Read<TreatmentData> {
  const yGrid = gridAt(args, context, Y_AT);
  const read = regressionData(yGrid, gridAt(args, context, COVARIATES_AT));
  if (isSpreadsheetErrorValue(read)) return read;
  const ts = treatmentsOf(gridAt(args, context, TREAT_AT), yGrid);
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

/** The covariance of (effect, POM0, POM1) from that of (effect, POM0): POM1 is their sum. */
function withPom1([[ee = 0, ec = 0] = [], [, cc = 0] = []]: number[][]): number[][] {
  return [
    [ee, ec, ee + ec],
    [ec, cc, ec + cc],
    [ee + ec, ec + cc, ee + cc + 2 * ec],
  ];
}

// TREATMENT.EFFECT(y, treat, covariates, [method], [part])
const treatmentEffectHandler: FunctionHandler = (args, context) => {
  const data = dataOf(args, context);
  if (isSpreadsheetErrorValue(data)) return data;
  const choice = choiceOf(args, context);
  if (isSpreadsheetErrorValue(choice)) return choice;
  const fit = treatmentEffect(data, choice.method, choice.part);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const [effect, pom0] = fit.estimates;
  const estimate = { names: [choice.part.toUpperCase(), "POM0", "POM1"], coefficients: [effect, pom0, effect + pom0], covariance: withPom1(fit.covariance) };
  return [...coefficientTable("", estimate, "normal"), ...labelledRows([["No. Observations", data.ys.length]])];
};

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
