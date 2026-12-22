/**
 * CONFORMAL.INTERVAL and CONFORMAL.SET: not Excel functions; split conformal prediction intervals and sets from a
 * model's predictions on a calibration set, as MAPIE computes them. Every cell of a table is a number (matrixArg);
 * arguments are read in order, each checked as soon as what it depends on is known, the first that fails answering. The rules live in conformal-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { DEFAULT_ALPHA, hasEnoughScores, isNormalized, predictionSets, quantileIntervals, splitIntervals } from "./conformal-math";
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

type Method = (typeof METHODS)[number];

interface IntervalArgs {
  actual: number[];
  calibration: Table;
  fresh: Table;
  alpha: number;
  method: Method;
}

/** A table argument read, then checked as soon as what it depends on is known: the first that fails answers. */
function checkedTable(args: string[], context: FunctionContext, index: number, check: (table: Table) => Read<true>): Read<Table> {
  const table = matrixArg(args, context, index);
  if (isSpreadsheetErrorValue(table)) return table;
  const verdict = check(table);
  return verdict === true ? table : verdict;
}

const hasRows = (table: Table, count: number): Read<true> => (table.length === count ? true : VALUE_ERROR);
const hasWidth = (table: Table, width: number): Read<true> => (table.every((row) => row.length === width) ? true : VALUE_ERROR);
const widthOf = (method: Method): number => (method === "split" ? 1 : BAND_WIDTH);

/** CONFORMAL.INTERVAL's arguments in order: actual, the calibration predictions (one per actual value), the new
 *  predictions, alpha and the method; the tables' widths wait for the method that decides them. */
function intervalArgs(args: string[], context: FunctionContext): Read<IntervalArgs> {
  const actual = seriesOf(matrixArg(args, context, ACTUAL_AT));
  if (isSpreadsheetErrorValue(actual)) return actual;
  const calibration = checkedTable(args, context, CALIBRATION_AT, (table) => hasRows(table, actual.length));
  if (isSpreadsheetErrorValue(calibration)) return calibration;
  const fresh = matrixArg(args, context, FRESH_AT);
  if (isSpreadsheetErrorValue(fresh)) return fresh;
  const alpha = alphaArg(args, context);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const method = wordArg(args, context, METHOD_AT, METHODS, "split");
  if (isSpreadsheetErrorValue(method)) return method;
  const widthError = [calibration, fresh].map((table) => hasWidth(table, widthOf(method))).find((verdict) => verdict !== true);
  return widthError ?? { actual, calibration, fresh, alpha, method };
}

/** The miscoverage levels MAPIE checks against the calibration size: the halves too for the default CQR. */
const checkedAlphas = (alpha: number, method: Method): number[] => (method === "cqr" ? [alpha, alpha / 2] : [alpha]);

const intervalRows = (bounds: [number, number][] | undefined): CellValue[][] | CellValue =>
  bounds === undefined ? NUM_ERROR : bounds.map((pair) => pair.map(finiteOrNum));

// CONFORMAL.INTERVAL(cal_actual, cal_pred, new_pred, [alpha], [method])
const intervalHandler: FunctionHandler = (args, context) => {
  const read = intervalArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const { actual, calibration, fresh, alpha, method } = read;
  if (!checkedAlphas(alpha, method).every((level) => hasEnoughScores(actual.length, level))) return NUM_ERROR;
  if (method === "split") return intervalRows(splitIntervals(actual, calibration.flat(), fresh.flat(), alpha));
  return intervalRows(quantileIntervals(actual, calibration, fresh, alpha, method === "cqr-symmetric"));
};

/** The calibration labels as classes counted from 0: whole numbers from 1 to the class count. */
function classesOf(labels: number[], classCount: number): Read<number[]> {
  return labels.every((label) => Number.isInteger(label) && label >= 1 && label <= classCount) ? labels.map((label) => label - 1) : NUM_ERROR;
}

/** Each row a probability per class, from 0 to 1 and summing to 1 as MAPIE requires; #NUM! otherwise. */
const isDistributionTable = (table: Table): Read<true> =>
  table.every((row) => row.every((value) => value >= 0 && value <= 1) && isNormalized(row)) ? true : NUM_ERROR;

/** The calibration probabilities: a row per label (#VALUE!), then the labels among its columns and each row a
 *  distribution (#NUM!). */
function calibrationTable(args: string[], context: FunctionContext, labels: number[]): Read<{ table: Table; classes: number[] }> {
  const table = checkedTable(args, context, CALIBRATION_AT, (candidate) => hasRows(candidate, labels.length));
  if (isSpreadsheetErrorValue(table)) return table;
  const classes = classesOf(labels, table[0]?.length ?? 0);
  if (isSpreadsheetErrorValue(classes)) return classes;
  const verdict = isDistributionTable(table);
  return verdict === true ? { table, classes } : verdict;
}

// CONFORMAL.SET(cal_labels, cal_probs, new_probs, [alpha])
const setHandler: FunctionHandler = (args, context) => {
  const labels = seriesOf(matrixArg(args, context, ACTUAL_AT));
  if (isSpreadsheetErrorValue(labels)) return labels;
  const calibration = calibrationTable(args, context, labels);
  if (isSpreadsheetErrorValue(calibration)) return calibration;
  const width = calibration.table[0]?.length ?? 0;
  const fresh = checkedTable(args, context, FRESH_AT, (table) => (hasWidth(table, width) === true ? isDistributionTable(table) : VALUE_ERROR));
  if (isSpreadsheetErrorValue(fresh)) return fresh;
  const alpha = alphaArg(args, context);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  if (!hasEnoughScores(labels.length, alpha)) return NUM_ERROR;
  return predictionSets(calibration.classes, calibration.table, fresh, alpha) ?? NUM_ERROR;
};

[
  {
    name: "CONFORMAL.INTERVAL",
    handler: intervalHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      'Split conformal prediction intervals, as MAPIE\'s SplitConformalRegressor: each new prediction ± the ⌈(1 − α)(n + 1)⌉-th smallest calibration residual |actual − predicted|, so a new value lies inside with probability at least 1 − α, in exact arithmetic, when the calibration rows were held out from fitting and are exchangeable with the new ones (alpha 0.1 by default; #NUM! unless the calibration rows reach 1/α and 1/(1 − α), as MAPIE requires); method "cqr" takes a lower and an upper quantile prediction per row and widens each side of a new band by the calibration threshold at α/2 of how far actual falls outside that side, as ConformalizedQuantileRegressor by default, and "cqr-symmetric" both sides by the threshold at α of max(lower − actual, actual − upper); spills lower and upper per new row (not an Excel function)',
    examples: ["CONFORMAL.INTERVAL(B2:B201, C2:C201, D2:D50, 0.1)", 'CONFORMAL.INTERVAL(B2:B201, C2:D201, E2:F50, 0.05, "cqr")'],
  },
  {
    name: "CONFORMAL.SET",
    handler: setHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "Split conformal prediction sets, as MAPIE's SplitConformalClassifier with the \"lac\" score: cal_labels are each calibration row's class as a column number of cal_probs; spills, per row of new_probs, TRUE for each class whose 1 − p passes the ⌈(1 − α)(n + 1)⌉-th smallest calibration 1 − p(true class) by no more than MAPIE's 1E-8, covering the true class with probability at least 1 − α, in exact arithmetic, for held-out, exchangeable rows (alpha 0.1 by default); each row of probabilities sums to 1 within 1E-5 (not an Excel function)",
    examples: ["CONFORMAL.SET(B2:B201, C2:E201, C202:E250)", "CONFORMAL.SET(B2:B201, C2:E201, C202:E250, 0.05)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
