/**
 * The rows and bounds LINPROG, MILP and QUADPROG read from their arguments after c: A_ub and b_ub, A_eq and b_eq,
 * then the bounds, at the same positions in each.
 */

import type { FunctionContext } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { boundsArg, boundValue, rowsArg } from "./linear-program-args";
import type { LinearProgramSpec } from "./linear-program-math";
import { cellGridKeepingBlanks, isLeftOut, referenceEmptyTextAsError, tableArg, type Read } from "./table-args";

const [A_UB_INDEX, B_UB_INDEX, A_EQ_INDEX, B_EQ_INDEX, BOUNDS_INDEX] = [1, 2, 3, 4, 5];
const NON_NEGATIVE = { lower: 0, upper: Infinity };

const optionalTable = (args: string[], context: FunctionContext, index: number): CellArray | undefined =>
  isLeftOut(args, index) ? undefined : tableArg(args, context, index);

/** The program's c, rows and bounds (every variable 0 or more when bounds are left out), all continuous. */
export function programArgs(args: string[], context: FunctionContext, c: number[]): Read<LinearProgramSpec> {
  const at = (index: number): CellArray | undefined => optionalTable(args, context, index);
  const inequalities = rowsArg(at(A_UB_INDEX), at(B_UB_INDEX), c.length);
  if (isSpreadsheetErrorValue(inequalities)) return inequalities;
  const equalities = rowsArg(at(A_EQ_INDEX), at(B_EQ_INDEX), c.length);
  if (isSpreadsheetErrorValue(equalities)) return equalities;
  // A blank bound cell is no bound, so the bounds keep the blanks of a reference or a call, which tableArg reads as 0;
  // a referenced cell holding empty text is text, not a blank.
  const boundsTable = isLeftOut(args, BOUNDS_INDEX)
    ? undefined
    : referenceEmptyTextAsError(args, context, BOUNDS_INDEX, cellGridKeepingBlanks(args, context, BOUNDS_INDEX));
  const bounds = boundsTable === undefined ? c.map(() => NON_NEGATIVE) : boundsArg(boundsTable, c.length, boundValue);
  if (isSpreadsheetErrorValue(bounds)) return bounds;
  return { c, inequalities, equalities, bounds, whole: c.map(() => false) };
}
