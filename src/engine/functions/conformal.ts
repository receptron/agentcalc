/**
 * CONFORMAL.INTERVAL and CONFORMAL.SET: not Excel functions; split conformal prediction intervals and sets from a
 * model's predictions on a calibration set, as MAPIE computes them. Every cell of a table is a number (matrixArg);
 * arguments are read in order, the first that fails answering. The rules live in conformal-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { DEFAULT_ALPHA, predictionSets, quantileIntervals, splitIntervals } from "./conformal-math";
import { matrixArg } from "./matrix";
import { optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [ACTUAL_AT, CALIBRATION_AT, FRESH_AT, ALPHA_AT, METHOD_AT] = [0, 1, 2, 3, 4];
const METHODS: readonly ("split" | "cqr" | "cqr-symmetric")[] = ["split", "cqr", "cqr-symmetric"];
const BAND_WIDTH = 2;

type Table = number[][];

const isSeries = (table: Table): boolean => table.length === 1 || table.every((row) => row.length === 1);

/** A table argument as a series of numbers: one row or one column, else #VALUE!. */
function seriesOf(table: Read<Table>): Read<number[]> {
  if (isSpreadsheetErrorValue(table)) return table;
  return isSeries(table) ? table.flat() : VALUE_ERROR;
}

/** The miscoverage α, 0.1 when left out, strictly between 0 and 1. */
function alphaArg(args: string[], context: FunctionContext): Read<number> {
  const alpha = optionalNumberArg(args, context, ALPHA_AT, DEFAULT_ALPHA);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  return alpha > 0 && alpha < 1 ? alpha : NUM_ERROR;
}

interface Calibration {
  first: number[];
  calibration: Table;
  fresh: Table;
  alpha: number;
}

/** The three tables and alpha, read in order: the first that fails answers. */
function calibrationArgs(args: string[], context: FunctionContext): Read<Calibration> {
  const first = seriesOf(matrixArg(args, context, ACTUAL_AT));
  if (isSpreadsheetErrorValue(first)) return first;
  const calibration = matrixArg(args, context, CALIBRATION_AT);
  if (isSpreadsheetErrorValue(calibration)) return calibration;
  const fresh = matrixArg(args, context, FRESH_AT);
  if (isSpreadsheetErrorValue(fresh)) return fresh;
  const alpha = alphaArg(args, context);
  return isSpreadsheetErrorValue(alpha) ? alpha : { first, calibration, fresh, alpha };
}

const intervalRows = (bounds: [number, number][] | undefined): CellValue[][] | CellValue =>
  bounds === undefined ? NUM_ERROR : bounds.map((pair) => pair.map(finiteOrNum));

function splitAnswer(actual: number[], calibration: Table, fresh: Table, alpha: number): CellValue[][] | CellValue {
  const predicted = seriesOf(calibration);
  const news = seriesOf(fresh);
  if (isSpreadsheetErrorValue(predicted)) return predicted;
  if (isSpreadsheetErrorValue(news)) return news;
  return predicted.length === actual.length ? intervalRows(splitIntervals(actual, predicted, news, alpha)) : VALUE_ERROR;
}

function quantileAnswer(actual: number[], calibration: Table, fresh: Table, alpha: number, symmetric: boolean): CellValue[][] | CellValue {
  const isBand = (table: Table): boolean => table.every((row) => row.length === BAND_WIDTH);
  if (!isBand(calibration) || !isBand(fresh) || calibration.length !== actual.length) return VALUE_ERROR;
  return intervalRows(quantileIntervals(actual, calibration, fresh, alpha, symmetric));
}

// CONFORMAL.INTERVAL(cal_actual, cal_pred, new_pred, [alpha], [method])
const intervalHandler: FunctionHandler = (args, context) => {
  const read = calibrationArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const method = wordArg(args, context, METHOD_AT, METHODS, "split");
  if (isSpreadsheetErrorValue(method)) return method;
  const { first, calibration, fresh, alpha } = read;
  return method === "split" ? splitAnswer(first, calibration, fresh, alpha) : quantileAnswer(first, calibration, fresh, alpha, method === "cqr-symmetric");
};

/** The calibration labels as classes counted from 0: whole numbers from 1 to the class count. */
function classesOf(labels: number[], classCount: number): Read<number[]> {
  return labels.every((label) => Number.isInteger(label) && label >= 1 && label <= classCount) ? labels.map((label) => label - 1) : NUM_ERROR;
}

const isProbabilityTable = (table: Table, width: number): boolean =>
  table.every((row) => row.length === width && row.every((value) => value >= 0 && value <= 1));

// CONFORMAL.SET(cal_labels, cal_probs, new_probs, [alpha])
const setHandler: FunctionHandler = (args, context) => {
  const read = calibrationArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const { first: labels, calibration: probabilities, fresh, alpha } = read;
  const width = probabilities[0]?.length ?? 0;
  if (probabilities.length !== labels.length || !fresh.every((row) => row.length === width)) return VALUE_ERROR;
  const classes = classesOf(labels, width);
  if (isSpreadsheetErrorValue(classes) || !isProbabilityTable(probabilities, width) || !isProbabilityTable(fresh, width)) return NUM_ERROR;
  return predictionSets(classes, probabilities, fresh, alpha) ?? NUM_ERROR;
};

[
  {
    name: "CONFORMAL.INTERVAL",
    handler: intervalHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      'Split conformal prediction intervals, as MAPIE\'s SplitConformalRegressor: each new prediction ± the ⌈(1 − α)(n + 1)⌉-th smallest calibration residual |actual − predicted|, so a new value lies inside with probability at least 1 − α (alpha 0.1 by default); method "cqr" takes a lower and an upper quantile prediction per row and widens each side of a new band by the calibration threshold at α/2 of how far actual falls outside that side, as ConformalizedQuantileRegressor by default, and "cqr-symmetric" both sides by the threshold at α of max(lower − actual, actual − upper); spills lower and upper per new row (not an Excel function)',
    examples: ["CONFORMAL.INTERVAL(B2:B201, C2:C201, D2:D50, 0.1)", 'CONFORMAL.INTERVAL(B2:B201, C2:D201, E2:F50, 0.05, "cqr")'],
  },
  {
    name: "CONFORMAL.SET",
    handler: setHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "Split conformal prediction sets, as MAPIE's SplitConformalClassifier with the \"lac\" score: cal_labels are each calibration row's class as a column number of cal_probs; spills, per row of new_probs, TRUE for each class whose 1 − p is within the ⌈(1 − α)(n + 1)⌉-th smallest calibration 1 − p(true class) (alpha 0.1 by default) (not an Excel function)",
    examples: ["CONFORMAL.SET(B2:B201, C2:E201, C202:E250)", "CONFORMAL.SET(B2:B201, C2:E201, C202:E250, 0.05)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
