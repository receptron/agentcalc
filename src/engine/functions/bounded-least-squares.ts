/**
 * NNLS and LSQ.LINEAR: not Excel or Google Sheets functions; least squares with x held at 0 or more, or in a box,
 * as scipy's nnls and lsq_linear state them. The rule lives in bounded-least-squares-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import { boundValue, rowsArg } from "./linear-program-args";
import { isSoleReference } from "../spillCandidate";
import { allRead, cellGrid, isLeftOut, tableArg, tableArgKeepingBlanks, type Read } from "./table-args";

const [LOWER_INDEX, UPPER_INDEX] = [2, 3];

interface LeastSquaresArgs {
  a: number[][];
  b: number[];
}

/** A as a table and b as one value per row of A; another shape is #VALUE!. */
function systemArgs(args: string[], context: FunctionContext): Read<LeastSquaresArgs> {
  const matrix = tableArg(args, context, 0);
  const width = matrix[0]?.length ?? 0;
  if (width === 0) return VALUE_ERROR;
  const rows = rowsArg(matrix, tableArg(args, context, 1), width);
  return isSpreadsheetErrorValue(rows) ? rows : { a: rows.coefficients, b: rows.rhs };
}

/** A bounds argument with its blanks kept, whether they come from a reference or from a call such as TAKE. */
const boundsTable = (args: string[], context: FunctionContext, index: number): CellArray =>
  isSoleReference((args[index] ?? "").trim()) ? cellGrid(args, context, index) : tableArgKeepingBlanks(args, context, index);

/** One bound for every x, or one per x along a row or a column; left out or a blank cell, `none`. */
function boundsLine(args: string[], context: FunctionContext, index: number, count: number, none: number): Read<number[]> {
  if (isLeftOut(args, index)) return Array.from({ length: count }, () => none);
  const table = boundsTable(args, context, index);
  if (table.length > 1 && table.some((row) => row.length > 1)) return VALUE_ERROR;
  const cells = table.flat();
  const values = allRead(cells.map((cell) => boundValue(cell, none)));
  if (isSpreadsheetErrorValue(values)) return values;
  if (values.length === 1) return Array.from({ length: count }, () => values[0] ?? none);
  return values.length === count ? values : VALUE_ERROR;
}

/** x, then the residual norm, down a column. */
function fitted(system: LeastSquaresArgs, lower: number[], upper: number[]): FormulaValue {
  const fit = boundedLeastSquares(system.a, system.b, lower, upper);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const column: CellArray = [...fit.x, fit.residualNorm].map((value) => [value]);
  return column;
}

const nnlsHandler: FunctionHandler = (args, context) => {
  const system = systemArgs(args, context);
  if (isSpreadsheetErrorValue(system)) return system;
  const width = system.a[0]?.length ?? 0;
  return fitted(
    system,
    Array.from({ length: width }, () => 0),
    Array.from({ length: width }, () => Infinity),
  );
};

const lsqLinearHandler: FunctionHandler = (args, context) => {
  const system = systemArgs(args, context);
  if (isSpreadsheetErrorValue(system)) return system;
  const width = system.a[0]?.length ?? 0;
  const lower = boundsLine(args, context, LOWER_INDEX, width, -Infinity);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = boundsLine(args, context, UPPER_INDEX, width, Infinity);
  return isSpreadsheetErrorValue(upper) ? upper : fitted(system, lower, upper);
};

const SYSTEM =
  "A is a table with one row per equation and b one value per row (a row or a column); blank cells are 0. Spills x, then the residual norm ‖A·x − b‖, down a column; solved by bounded-variable least squares with residuals worked exactly, as accurate as numpy lstsq";

functionRegistry.register({
  name: "NNLS",
  handler: nnlsHandler,
  minArgs: 2,
  maxArgs: 2,
  category: "Mathematical",
  spills: true,
  description: `Non-negative least squares as scipy's nnls states it: the x ≥ 0 minimising ‖A·x − b‖. ${SYSTEM}. #VALUE! when sizes disagree or a cell is text (not an Excel function)`,
  examples: ["NNLS({1,2;3,4;5,6}, {1;-1;2})", "NNLS(B2:D20, E2:E20)"],
});

functionRegistry.register({
  name: "LSQ.LINEAR",
  handler: lsqLinearHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Mathematical",
  spills: true,
  description: `Least squares in a box as scipy's lsq_linear states it: the x with lower ≤ x ≤ upper minimising ‖A·x − b‖. ${SYSTEM}. lower and upper are one value for every x or one per x, along a row or a column; left out or a blank cell is no bound, as is "-inf" or a value at or below -1E+308 for lower and "inf" or a value at or above 1E+308 for upper. #NUM! when a lower bound is not below its upper, #VALUE! when sizes disagree (not an Excel function)`,
  examples: ["LSQ.LINEAR({1,2;3,4;5,6}, {1;-1;2}, 0, 1)", "LSQ.LINEAR(B2:D20, E2:E20, {0,0,-1}, {1,1,1})"],
});
