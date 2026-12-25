/**
 * RIDGE, LASSO, ELASTICNET, ELASTICNET.PATH and ELASTICNET.CV: not Excel or Sheets functions; scikit-learn's
 * Ridge, Lasso, ElasticNet, enet_path and ElasticNetCV, with y and x read as OLS reads them. The rules live
 * in penalized-regression-math.ts, penalized-table-math.ts and elastic-net-path-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitsInSheet } from "../cellArray";
import { alphaGrid, crossValidatedAlpha, pathFits, pathTable } from "./elastic-net-path-math";
import { regressionData, type RegressionData } from "./linest-math";
import { fitTablesOf, laidOutFit } from "./linest";
import { defaultNames, withoutHeader } from "./ols-math";
import { centred } from "./penalized-regression-math";
import { penalizedFit, penaltyTable } from "./penalized-table-math";
import { asRegressionFailure } from "./regressionFailure";
import { sampleSeed } from "./sample-math";
import { booleanArg, isLeftOut, numberArg, type Read } from "./table-args";

// scikit-learn's defaults: n_alphas for a path and the grid ElasticNetCV searches, and KFold's folds.
const DEFAULT_ALPHAS = 100;
const DEFAULT_FOLDS = 5;
// The seed the folds are drawn with when none is given, so a recalculation answers the same.
const DEFAULT_SEED = 0;
// The most alphas a path or a search may fit, each a full descent.
const MAX_ALPHAS = 10_000;
// A cross-validation needs at least two folds, as KFold does.
const LEAST_FOLDS = 2;

interface Fitted {
  data: RegressionData;
  names: CellValue[];
}

/** known_y and known_x, the first row their names when has_header (at `headerAt`) is TRUE; no row of data
 *  below a header is #NUM!. */
function fittedArgs(args: string[], context: FunctionContext, headerAt: number | null): Read<Fitted> {
  const hasHeader = headerAt === null ? false : asRegressionFailure(booleanArg(args, context, headerAt, false));
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const grids = laidOutFit(fitTablesOf(requiredArg(context, args, 0), requiredArg(context, args, 1), context), hasHeader);
  if (isSpreadsheetErrorValue(grids)) return grids;
  const { yGrid, xGrid } = grids;
  const read = hasHeader ? withoutHeader(yGrid, xGrid) : { yGrid, xGrid, names: null };
  const data = regressionData(read.yGrid, read.xGrid);
  if (isSpreadsheetErrorValue(data)) return data;
  if (data.ys.length === 0) return NUM_ERROR;
  return { data, names: read.names ?? defaultNames(data.columns.length) };
}

/** A number at `at`, an error read as #VALUE! as the regression functions read their arguments. */
const valueArg = (args: string[], context: FunctionContext, at: number): Read<number> => asRegressionFailure(numberArg(args, context, at));

/** A whole number at `at`, `fallback` when left out, #NUM! below `least` or above `most`. */
function wholeArg(args: string[], context: FunctionContext, at: number, fallback: number, [least, most]: [number, number]): Read<number> {
  if (isLeftOut(args, at)) return fallback;
  const value = valueArg(args, context, at);
  if (isSpreadsheetErrorValue(value)) return value;
  const whole = Math.trunc(value);
  return whole >= least && whole <= most ? whole : NUM_ERROR;
}

/** Where a penalised fit reads its arguments: l1_ratio's place, or the ratio it fixes (null for RIDGE's
 *  scale), and where standardize is (has_header follows it). */
interface PenaltyShape {
  ratio: { at: number } | { fixed: number | null };
  flagsAt: number;
}

const RIDGE_SHAPE: PenaltyShape = { ratio: { fixed: null }, flagsAt: 3 };
const LASSO_SHAPE: PenaltyShape = { ratio: { fixed: 1 }, flagsAt: 3 };
const ELASTIC_NET_SHAPE: PenaltyShape = { ratio: { at: 3 }, flagsAt: 4 };

const ratioOf = (args: string[], context: FunctionContext, { ratio }: PenaltyShape): Read<number | null> =>
  "at" in ratio ? valueArg(args, context, ratio.at) : ratio.fixed;

/** The fit's table: alpha at 2, then l1_ratio, standardize and has_header where `shape` has them. */
function penaltyAnswer(args: string[], context: FunctionContext, shape: PenaltyShape): CellValue[][] | SpreadsheetError {
  const fitted = fittedArgs(args, context, shape.flagsAt + 1);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const alpha = valueArg(args, context, 2);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const l1Ratio = ratioOf(args, context, shape);
  if (isSpreadsheetErrorValue(l1Ratio)) return l1Ratio;
  const standardize = asRegressionFailure(booleanArg(args, context, shape.flagsAt, false));
  if (isSpreadsheetErrorValue(standardize)) return standardize;
  const fit = penalizedFit({ data: fitted.data, alpha, l1Ratio, standardize });
  return isSpreadsheetErrorValue(fit) ? fit : penaltyTable(fit, fitted.data, fitted.names);
}

// RIDGE(known_y, known_x, alpha, [standardize], [has_header])
const ridgeHandler: FunctionHandler = (args, context) => penaltyAnswer(args, context, RIDGE_SHAPE);
// LASSO(known_y, known_x, alpha, [standardize], [has_header])
const lassoHandler: FunctionHandler = (args, context) => penaltyAnswer(args, context, LASSO_SHAPE);
// ELASTICNET(known_y, known_x, alpha, l1_ratio, [standardize], [has_header])
const elasticNetHandler: FunctionHandler = (args, context) => penaltyAnswer(args, context, ELASTIC_NET_SHAPE);

interface GridArgs extends Fitted {
  l1Ratio: number;
}

/** known_y and known_x, then l1_ratio at 2 for a grid: above 0 (scikit-learn builds no grid without an L1
 *  share) and at most 1. */
function gridArgs(args: string[], context: FunctionContext): Read<GridArgs> {
  const fitted = fittedArgs(args, context, null);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const ratio = valueArg(args, context, 2);
  if (isSpreadsheetErrorValue(ratio)) return ratio;
  return ratio > 0 && ratio <= 1 ? { ...fitted, l1Ratio: ratio } : NUM_ERROR;
}

// ELASTICNET.PATH(known_y, known_x, l1_ratio, [n_alphas])
const pathHandler: FunctionHandler = (args, context) => {
  const fitted = gridArgs(args, context);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const { l1Ratio } = fitted;
  const count = wholeArg(args, context, 3, DEFAULT_ALPHAS, [1, MAX_ALPHAS]);
  if (isSpreadsheetErrorValue(count)) return count;
  if (!fitsInSheet(count + 1, fitted.data.columns.length + 2)) return NUM_ERROR;
  const prepared = centred(fitted.data, false);
  const alphas = alphaGrid(prepared, l1Ratio, count);
  const fits = pathFits(prepared, l1Ratio, alphas);
  return isSpreadsheetErrorValue(fits) ? fits : pathTable(alphas, fits, fitted.names);
};

/** The seed at 4 as SAMPLE reads it, 0 when left out. */
function seedArg(args: string[], context: FunctionContext): Read<number> {
  if (isLeftOut(args, 4)) return DEFAULT_SEED;
  const value = valueArg(args, context, 4);
  return isSpreadsheetErrorValue(value) ? value : sampleSeed(value);
}

// ELASTICNET.CV(known_y, known_x, l1_ratio, [folds], [seed])
const crossValidationHandler: FunctionHandler = (args, context) => {
  const fitted = gridArgs(args, context);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const folds = wholeArg(args, context, 3, DEFAULT_FOLDS, [LEAST_FOLDS, fitted.data.ys.length]);
  if (isSpreadsheetErrorValue(folds)) return folds;
  const seed = seedArg(args, context);
  return isSpreadsheetErrorValue(seed) ? seed : crossValidatedAlpha({ data: fitted.data, l1Ratio: fitted.l1Ratio, folds, seed, count: DEFAULT_ALPHAS });
};

const READING = "y and x read as OLS reads them (x of y's shape, or a column per variable), a cell that is not a number #VALUE!";
const SCALE =
  "scikit-learn's scale, 1/(2n)·‖y − Xw − b‖² + alpha·l1_ratio·‖w‖₁ + alpha·(1 − l1_ratio)/2·‖w‖² (statsmodels' fit_regularized alpha on centred data)";
const TABLE =
  'spills a label and a value per row: "const" (not penalised), each x (named from the first row when has_header is TRUE), "R-squared" and "Non-zero" (the coefficients not 0); standardize TRUE fits on each x divided by its population standard deviation, as StandardScaler, and reports the coefficients at the data\'s scale; alpha 0 is OLS\'s fit; alpha below 0 is #NUM!';

[
  {
    name: "RIDGE",
    handler: ridgeHandler,
    minArgs: 3,
    maxArgs: 5,
    description: `Ridge regression as scikit-learn's Ridge, minimising ‖y − Xw − b‖² + alpha·‖w‖² (n·alpha on ELASTICNET's scale), ${READING}; ${TABLE} (not an Excel function)`,
    examples: ["RIDGE(B2:B100, C2:F100, 1)", "RIDGE(B1:B100, C1:F100, 10, TRUE, TRUE)"],
  },
  {
    name: "LASSO",
    handler: lassoHandler,
    minArgs: 3,
    maxArgs: 5,
    description: `The lasso as scikit-learn's Lasso, ELASTICNET with l1_ratio 1, on ${SCALE}, ${READING}; ${TABLE}; #NUM! when the coordinate descent does not settle (not an Excel function)`,
    examples: ["LASSO(B2:B100, C2:F100, 0.1)", "LASSO(B1:B100, C1:F100, 0.05, TRUE, TRUE)"],
  },
  {
    name: "ELASTICNET",
    handler: elasticNetHandler,
    minArgs: 4,
    maxArgs: 6,
    description: `The elastic net as scikit-learn's ElasticNet on ${SCALE}, ${READING}; l1_ratio outside 0 to 1 is #NUM!; ${TABLE}; #NUM! when the coordinate descent does not settle (not an Excel function)`,
    examples: ["ELASTICNET(B2:B100, C2:F100, 0.1, 0.5)", "ELASTICNET(B1:B100, C1:F100, 0.1, 0.5, TRUE, TRUE)"],
  },
  {
    name: "ELASTICNET.PATH",
    handler: pathHandler,
    minArgs: 3,
    maxArgs: 4,
    description: `The elastic net's coefficients along scikit-learn's grid of n_alphas (100 when left out, at most ${MAX_ALPHAS}) penalties, from the least alpha that makes every coefficient 0 down by a factor of 1000, as enet_path; ${READING}; l1_ratio above 0 and at most 1; spills a header row, then per alpha the alpha, the constant and each coefficient (not an Excel function)`,
    examples: ["ELASTICNET.PATH(B2:B100, C2:F100, 1)", "ELASTICNET.PATH(B2:B100, C2:F100, 0.5, 20)"],
  },
  {
    name: "ELASTICNET.CV",
    handler: crossValidationHandler,
    minArgs: 3,
    maxArgs: 5,
    description: `The alpha of ELASTICNET.PATH's grid (100 penalties) with the least mean squared error over k folds, as scikit-learn's ElasticNetCV with KFold(folds, shuffle=True, random_state=seed): folds 5 and seed 0 when left out, folds from 2 to the rows; ${READING}; l1_ratio above 0 and at most 1 (not an Excel function)`,
    examples: ["ELASTICNET.CV(B2:B100, C2:F100, 1)", "ELASTICNET.CV(B2:B100, C2:F100, 0.5, 10, 42)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: definition.name !== "ELASTICNET.CV" }));
