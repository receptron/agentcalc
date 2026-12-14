/**
 * MINIMIZE's and MAXIMIZE's constraints, after method: A_ub and b_ub, A_eq and b_eq (LINPROG's rows over x in
 * reading order), then g_ub and g_eq, LAMBDAs of the table x for g_ub(x) ≤ 0 and g_eq(x) = 0.
 */

import { isCellArray } from "../cellArray";
import { requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { tableCallee } from "./let-lambda";
import { rowsArg } from "./linear-program-args";
import type { ConstraintSet } from "./slsqp-math";
import { isLeftOut, tableArg, type Read } from "./table-args";
import type { VectorValues } from "./vector-difference-math";

const [A_UB_INDEX, B_UB_INDEX, A_EQ_INDEX, B_EQ_INDEX, G_UB_INDEX, G_EQ_INDEX] = [5, 6, 7, 8, 9, 10];
const CONSTRAINT_INDEXES = [A_UB_INDEX, B_UB_INDEX, A_EQ_INDEX, B_EQ_INDEX, G_UB_INDEX, G_EQ_INDEX];

/** x as the table a LAMBDA is called with: rows of `columns` values, in reading order. */
export const shapedTable = (x: number[], columns: number): CellArray =>
  Array.from({ length: x.length / columns }, (_, row) => x.slice(row * columns, (row + 1) * columns));

/** What a constraint LAMBDA answers: its numbers in reading order, its own error, or #VALUE! for anything else. */
export function constraintAnswer(value: FormulaValue): Read<number[]> {
  const cells = isCellArray(value) ? value.flat() : [value];
  const failed = cells.find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  return cells.length > 0 && cells.every((cell) => typeof cell === "number" && Number.isFinite(cell))
    ? cells.filter((cell) => typeof cell === "number")
    : VALUE_ERROR;
}

/** The LAMBDA at `index` as constraint values. */
function lambdaValues(args: string[], context: FunctionContext, index: number, columns: number): Read<VectorValues | undefined> {
  if (isLeftOut(args, index)) return undefined;
  const callee = tableCallee(requiredArg(context, args, index), 1, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  return (x) => constraintAnswer(callee([shapedTable(x, columns)]));
}

const optionalTable = (args: string[], context: FunctionContext, index: number): CellArray | undefined =>
  isLeftOut(args, index) ? undefined : tableArg(args, context, index);

/** The constraints over `size` coordinates, or none when every constraint argument is left out. */
export function constraintArgs(args: string[], context: FunctionContext, size: number, columns: number): Read<ConstraintSet | undefined> {
  if (CONSTRAINT_INDEXES.every((index) => isLeftOut(args, index))) return undefined;
  const at = (index: number): CellArray | undefined => optionalTable(args, context, index);
  const linearInequalities = rowsArg(at(A_UB_INDEX), at(B_UB_INDEX), size);
  if (isSpreadsheetErrorValue(linearInequalities)) return linearInequalities;
  const linearEqualities = rowsArg(at(A_EQ_INDEX), at(B_EQ_INDEX), size);
  if (isSpreadsheetErrorValue(linearEqualities)) return linearEqualities;
  const inequalities = lambdaValues(args, context, G_UB_INDEX, columns);
  if (isSpreadsheetErrorValue(inequalities)) return inequalities;
  const equalities = lambdaValues(args, context, G_EQ_INDEX, columns);
  if (isSpreadsheetErrorValue(equalities)) return equalities;
  return { linearInequalities, linearEqualities, inequalities, equalities };
}
