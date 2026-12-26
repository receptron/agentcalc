/**
 * INTERP2: not an Excel function; a value on a rectilinear grid at (x, y), as scipy's
 * RegularGridInterpolator answers it. x and y are read cell by cell, so ranges or arrays of one shape
 * answer pair by pair; the grid's axes are series, read as INTERP reads its known points, and its values a
 * matrix, read as MINVERSE reads one. The rules live in grid-interpolation-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellValue, FormulaValue } from "../types";
import { GRID_METHODS, gridError, gridValueAt, type Grid, type GridMethod } from "./grid-interpolation-math";
import { matrixArg } from "./matrix";
import { oversizedCells } from "./pairSides";
import { booleanArg, isLeftOut, numberCellsArg, type Read } from "./table-args";
import { seriesArg } from "./time-series";

const METHOD_PLACE = 5;
const EXTRAPOLATE_PLACE = 6;

/** grid_x, grid_y and grid_values, the third to fifth arguments. */
function gridArg(args: string[], context: FunctionContext): Grid | SpreadsheetError {
  const xs = seriesArg(args, context, 2);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const ys = seriesArg(args, context, 3);
  if (isSpreadsheetErrorValue(ys)) return ys;
  const values = matrixArg(args, context, 4);
  return isSpreadsheetErrorValue(values) ? values : { xs: xs.values, ys: ys.values, values };
}

/** The method: "linear" when left out, else one of GRID_METHODS in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): Read<GridMethod> {
  if (isLeftOut(args, METHOD_PLACE)) return "linear";
  const value = context.evaluateFormula(requiredArg(context, args, METHOD_PLACE));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return GRID_METHODS.find((method) => method === name) ?? VALUE_ERROR;
}

const sole = (cells: Read<number>[][]): Read<number> | undefined => (cells.length === 1 && cells[0]?.length === 1 ? cells[0][0] : undefined);

/** Points answered one by one, or the stored cells of a reference too large to lay out, whose answers could not be
 *  laid out either. */
export type Points = Read<number>[][] | SparseGrid;

export const isOversizedPoints = (points: Points): points is SparseGrid => !Array.isArray(points);

/** A points argument as `numberCellsArg` reads it, except a reference too large to lay out, kept as its stored cells. */
export const pointsArg = (args: string[], context: FunctionContext, index: number): Points =>
  oversizedCells(requiredArg(context, args, index), context) ?? numberCellsArg(args, context, index);

/** `pairedPoints` where points are stored: a single cell pairs with them, else only stored points of the same rows and
 *  columns do, since no table laid out has as many cells; null when they pair. */
function oversizedPairing(xs: Points, ys: Points): SpreadsheetError | null {
  const single = (points: Points): boolean => !isOversizedPoints(points) && sole(points) !== undefined;
  if (single(xs) || single(ys)) return null;
  const alike = isOversizedPoints(xs) && isOversizedPoints(ys) && xs.size === ys.size && xs.columns === ys.columns;
  return alike ? null : NA_ERROR;
}

/** The (x, y) pairs to answer: a single cell pairs with every cell of the other, else the shapes must match. */
function pairedPoints(xs: Read<number>[][], ys: Read<number>[][]): [Read<number>, Read<number>][][] | SpreadsheetError {
  const [soleX, soleY] = [sole(xs), sole(ys)];
  if (soleX !== undefined) return ys.map((row) => row.map((y) => [soleX, y]));
  if (soleY !== undefined) return xs.map((row) => row.map((x) => [x, soleY]));
  const sameShape = xs.length === ys.length && xs.every((row, i) => row.length === ys[i]?.length);
  return sameShape ? xs.map((row, i) => row.map((x, j) => [x, ys[i]?.[j] ?? NA_ERROR])) : NA_ERROR;
}

/** The grid, method and flag after the points, the first error among them answering. */
function settingsArg(args: string[], context: FunctionContext): { grid: Grid; method: GridMethod; extrapolate: boolean } | SpreadsheetError {
  const grid = gridArg(args, context);
  if (isSpreadsheetErrorValue(grid)) return grid;
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const extrapolate = booleanArg(args, context, EXTRAPOLATE_PLACE);
  if (isSpreadsheetErrorValue(extrapolate)) return extrapolate;
  return gridError(grid, method) ?? { grid, method, extrapolate };
}

/** The answer at each pair of points: one answer for one pair, a table in the points' shape otherwise. */
function answersAt(points: [Read<number>, Read<number>][][], settings: { grid: Grid; method: GridMethod; extrapolate: boolean }): FormulaValue {
  const answers: CellValue[][] = points.map((row) =>
    row.map(([x, y]) => {
      if (isSpreadsheetErrorValue(x)) return x;
      return isSpreadsheetErrorValue(y) ? y : gridValueAt(settings.grid, x, y, settings.method, settings.extrapolate);
    }),
  );
  return answers.length === 1 && answers[0]?.length === 1 ? (answers[0][0] ?? NA_ERROR) : answers;
}

// INTERP2(x, y, grid_x, grid_y, grid_values, [method], [extrapolate]): stored points answer #NUM!, the cap's answer,
// after every other check.
const interp2Handler: FunctionHandler = (args, context): FormulaValue => {
  const [xs, ys] = [pointsArg(args, context, 0), pointsArg(args, context, 1)];
  const points = isOversizedPoints(xs) || isOversizedPoints(ys) ? oversizedPairing(xs, ys) : pairedPoints(xs, ys);
  if (isSpreadsheetErrorValue(points)) return points;
  const settings = settingsArg(args, context);
  if (isSpreadsheetErrorValue(settings)) return settings;
  return points === null ? NUM_ERROR : answersAt(points, settings);
};

functionRegistry.register({
  name: "INTERP2",
  handler: interp2Handler,
  minArgs: 5,
  maxArgs: 7,
  category: "Statistical",
  spills: true,
  description:
    'Returns the value at (x, y) on a grid with grid_x along the top, grid_y down the side and a row of grid_values per y, as scipy\'s RegularGridInterpolator: "linear" (the default), "nearest" or "cubic"; outside the grid #N/A unless extrapolate is TRUE; arrays of x and y answer each pair (not an Excel function)',
  examples: ["INTERP2(2.5, 1500, B1:F1, A2:A10, B2:F10)", 'INTERP2(D2:D5, E2:E5, B1:F1, A2:A10, B2:F10, "cubic")'],
});
