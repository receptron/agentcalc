/**
 * LINEST, LOGEST, GROWTH, and TREND at several new x: least squares over one or more x variables,
 * reading known_y and known_x whole, as tables. The rules live in linest-math.ts.
 */

import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import { isFormulaError, type FormulaError } from "../formulaError";
import { isSpreadsheetErrorValue, NUM_ERROR, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { namesMissingSheet } from "../rangeArguments";
import type { CellValue, FormulaValue } from "../types";
import { fitRegression, linestTable, predict, regressionData, type Regression, type RegressionData } from "./linest-math";
import { scaledRegression, unscaledFit, unscaledTable } from "./linestScale";
import { trendAt } from "./regression-math";
import { booleanArg } from "./table-args";
import { asRegressionFailure } from "./regressionFailure";
import { onceReadReferenceOf } from "./chosenArgument";

/** An argument's cells in rows, blanks kept as blanks; one value is a 1×1 table, and so is a calculation
 *  that fails (`1/0`), as its error value, read in its turn like an error cell. A formula the engine
 *  cannot read (an unknown failure) still fails the whole formula, and so does a missing sheet, through the
 *  handler's own read. The failure is answered as it came, not calculated again: a volatile one would draw twice. */
export const gridArg = (arg: string, context: FunctionContext): CellValue[][] => gridRead(arg, context).grid;

/** `arg`, or the range a slice ISREF calls a reference (TAKE, DROP) names, so its blanks are read blank. */
const namedRange = (arg: string, context: FunctionContext): string => onceReadReferenceOf(context)(arg.trim()) ?? arg;

/** gridArg's table, and the failure it holds as an error cell when it caught one. */
export interface GridRead {
  readonly grid: CellValue[][];
  readonly failure: FormulaError | null;
}

/** gridArg, with the failure it caught kept for a reading that would throw it. */
export function gridRead(arg: string, context: FunctionContext): GridRead {
  if (!context.getRangeGrid) return { grid: [[context.evaluateFormula(arg)]], failure: null };
  try {
    return { grid: context.getRangeGrid(namedRange(arg, context)), failure: null };
  } catch (failure) {
    if (!isFormulaError(failure) || failure.errorType === "unknown") throw failure;
    if (namesMissingSheet(arg, context.sheetNames)) return { grid: [[context.evaluateFormula(arg)]], failure: null };
    return { grid: [[spreadsheetError(failure.display)]], failure };
  }
}

const isLeftOut = (args: string[], index: number): boolean => (args[index]?.trim() ?? "") === "";

const optionalGrid = (args: string[], context: FunctionContext, index: number): CellValue[][] | null => {
  const arg = args[index];
  return arg === undefined || isLeftOut(args, index) ? null : gridArg(arg, context);
};

/** known_y and known_x (null when left out), each read once: the fit's data and the new x laid out from them share it. */
export interface FitGrids {
  readonly yGrid: CellValue[][];
  readonly xGrid: CellValue[][] | null;
}

export const fitGrids = (args: string[], context: FunctionContext): FitGrids => ({
  yGrid: gridArg(requiredArg(context, args, 0), context),
  xGrid: optionalGrid(args, context, 1),
});

/** known_y and known_x as a fit's data, y taken through `transformY` (LOGEST's and GROWTH's ln). */
function readData(grids: FitGrids, transformY: (ys: number[]) => number[] | SpreadsheetError): RegressionData | SpreadsheetError {
  const data = regressionData(grids.yGrid, grids.xGrid);
  if (isSpreadsheetErrorValue(data)) return data;
  const ys = transformY(data.ys);
  return isSpreadsheetErrorValue(ys) ? ys : { ...data, ys };
}

const untransformed = (ys: number[]): number[] => ys;

/** The error reading known_y and known_x gives, in Excel's order (known_y's cells, known_x's shape,
 *  known_x's cells), or undefined when they read as a fit's data. */
export function fitDataError(grids: FitGrids): SpreadsheetError | undefined {
  const data = readData(grids, untransformed);
  return isSpreadsheetErrorValue(data) ? data : undefined;
}

/** ln y, for the exponential fits; a y that is not positive has none: #NUM!. */
const logarithms = (ys: number[]): number[] | SpreadsheetError => (ys.every((y) => y > 0) ? ys.map(Math.log) : NUM_ERROR);

/** The fit LINEST and LOGEST describe, with its table. */
function regressionTable(args: string[], context: FunctionContext, transformY: typeof logarithms): CellValue[][] | SpreadsheetError {
  const data = readData(fitGrids(args, context), transformY);
  if (isSpreadsheetErrorValue(data)) return data;
  const withConstant = flagArg(args, context, 2, true);
  if (isSpreadsheetErrorValue(withConstant)) return withConstant;
  const stats = flagArg(args, context, 3);
  if (isSpreadsheetErrorValue(stats)) return stats;
  const scaled = scaledRegression(data);
  return unscaledTable(linestTable(fitRegression(scaled.data, withConstant), scaled.data, stats), scaled);
}

const linestHandler: FunctionHandler = (args, context) => regressionTable(args, context, untransformed);

// LOGEST's first row is the exponential curve's own: e to each coefficient and to the constant.
const logestHandler: FunctionHandler = (args, context) => {
  const table = regressionTable(args, context, logarithms);
  if (isSpreadsheetErrorValue(table)) return table;
  const [coefficients = [], ...stats] = table;
  return [coefficients.map((value) => (typeof value === "number" ? Math.exp(value) : value)), ...stats];
};

/** The new x values, as numbers in rows; a cell that is not a number, digit text and an error included, is #VALUE!. */
export const newXs = (grid: CellValue[][]): number[][] | SpreadsheetError =>
  grid.flat().every(isRangeNumber) ? grid.map((row) => row.map(toNumber)) : VALUE_ERROR;

/** const or stats, an error read as #VALUE!. */
const flagArg = (args: string[], context: FunctionContext, index: number, fallback = false): boolean | SpreadsheetError =>
  asRegressionFailure(booleanArg(args, context, index, fallback));

/** The fit's predictions at new x laid out as Excel lays them: for one variable, one per cell of
 *  new_x; for several, one per row of new_x (a column of y) or per column (a row of y), new_x
 *  holding one value per variable there, or #REF!. */
export function predictions(data: RegressionData, grid: number[][], at: (xs: number[]) => CellValue): FormulaValue {
  if (data.columns.length === 1) return grid.map((row) => row.map((x) => at([x])));
  const variables = data.columns.length;
  if (!data.byRows) return grid.every((row) => row.length === variables) ? grid.map((row) => [at(row)]) : REF_ERROR;
  if (grid.length !== variables) return REF_ERROR;
  return [Array.from({ length: grid[0]?.length ?? 0 }, (_, col) => at(grid.map((row) => row[col] ?? 0)))];
}

/** known_x as new_x when new_x is left out: the x written, or 1, 2, 3, … laid out as known_y is. */
export function defaultNewXs({ yGrid, xGrid }: FitGrids): CellValue[][] {
  if (xGrid) return xGrid;
  const width = yGrid[0]?.length ?? 0;
  return yGrid.map((row, r) => row.map((_, c) => r * width + c + 1));
}

/** new_x at `at`: known_x, or 1, 2, 3, … when it is left out; otherwise the table read once, `written` where the
 *  caller has read it already. */
export const newXGrid = (args: string[], context: FunctionContext, grids: FitGrids, at: number, written: CellValue[][] | null = null): CellValue[][] =>
  isLeftOut(args, at) ? defaultNewXs(grids) : (written ?? gridArg(requiredArg(context, args, at), context));

/** How a fit answers at one set of new x values. */
type Predictor = (fit: Regression, data: RegressionData, withConstant: boolean) => (xs: number[]) => CellValue;

/** TREND and GROWTH at every new x (known_x when new_x is left out). */
function curveAt(
  args: string[],
  context: FunctionContext,
  transformY: typeof logarithms,
  predictor: Predictor,
  written: CellValue[][] | null = null,
): FormulaValue {
  const grids = fitGrids(args, context);
  const data = readData(grids, transformY);
  if (isSpreadsheetErrorValue(data)) return data;
  const grid = newXs(newXGrid(args, context, grids, 2, written));
  if (isSpreadsheetErrorValue(grid)) return grid;
  const withConstant = flagArg(args, context, 3, true);
  if (isSpreadsheetErrorValue(withConstant)) return withConstant;
  const scaled = scaledRegression(data);
  return predictions(data, grid, predictor(unscaledFit(fitRegression(scaled.data, withConstant), scaled), data, withConstant));
}

/** TREND at a table of new x. One variable is fitted as TREND at one new x fits it (trendAt), so a
 *  cell of the table answers what TREND at that x alone answers. */
export const trendOverTable = (args: string[], context: FunctionContext, written: CellValue[][] | null = null): FormulaValue =>
  curveAt(
    args,
    context,
    untransformed,
    (fit, data, withConstant) => {
      const [xs] = data.columns;
      if (data.columns.length === 1 && xs) return ([x = 0]) => trendAt(data.ys, xs, x, withConstant);
      return (row) => predict(fit, row);
    },
    written,
  );

const growthHandler: FunctionHandler = (args, context) => curveAt(args, context, logarithms, (fit) => (xs) => Math.exp(predict(fit, xs)));

const LINEST_FUNCTIONS = [
  {
    name: "LINEST",
    handler: linestHandler,
    description:
      "Returns the least-squares line's coefficients, from the last x to the first, then the constant; with stats TRUE, also their standard errors, r², the standard error of y, F, the degrees of freedom and the sums of squares; spills",
    examples: ["LINEST(B2:B20, A2:A20)", "LINEST(E2:E12, A2:D12, TRUE, TRUE)"],
  },
  {
    name: "LOGEST",
    handler: logestHandler,
    description: "Returns the bases of the exponential curve y = b·m₁^x₁·…·mₙ^xₙ fitted to known_y (each y > 0), laid out as LINEST lays out its line; spills",
    examples: ["LOGEST(B2:B20, A2:A20)", "LOGEST(B2:B20, A2:A20, TRUE, TRUE)"],
  },
  {
    name: "GROWTH",
    handler: growthHandler,
    description: "Returns the exponential curve LOGEST fits, at each new x (known_x when new_x is left out); spills",
    examples: ["GROWTH(B2:B20, A2:A20, A21:A23)", "GROWTH(B2:B20, , 21)"],
  },
];

LINEST_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, minArgs: 1, maxArgs: 4, category: "Statistical", spills: true }));
