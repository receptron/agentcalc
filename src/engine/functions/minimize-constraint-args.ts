/**
 * MINIMIZE's and MAXIMIZE's constraints, after method: A_ub and b_ub, A_eq and b_eq (LINPROG's rows over x in
 * reading order).
 */

import type { FunctionContext } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { rowsArg } from "./linear-program-args";
import type { ConstraintSet } from "./slsqp-math";
import { isLeftOut, tableArg, type Read } from "./table-args";

const [A_UB_INDEX, B_UB_INDEX, A_EQ_INDEX, B_EQ_INDEX] = [5, 6, 7, 8];
const CONSTRAINT_INDEXES = [A_UB_INDEX, B_UB_INDEX, A_EQ_INDEX, B_EQ_INDEX];

/** x as the table a LAMBDA is called with: rows of `columns` values, in reading order. */
export const shapedTable = (x: number[], columns: number): CellArray =>
  Array.from({ length: x.length / columns }, (_, row) => x.slice(row * columns, (row + 1) * columns));

const optionalTable = (args: string[], context: FunctionContext, index: number): CellArray | undefined =>
  isLeftOut(args, index) ? undefined : tableArg(args, context, index);

/** The constraints over `size` coordinates, or none when every constraint argument is left out. */
export function constraintArgs(args: string[], context: FunctionContext, size: number): Read<ConstraintSet | undefined> {
  if (CONSTRAINT_INDEXES.every((index) => isLeftOut(args, index))) return undefined;
  const at = (index: number): CellArray | undefined => optionalTable(args, context, index);
  const linearInequalities = rowsArg(at(A_UB_INDEX), at(B_UB_INDEX), size);
  if (isSpreadsheetErrorValue(linearInequalities)) return linearInequalities;
  const linearEqualities = rowsArg(at(A_EQ_INDEX), at(B_EQ_INDEX), size);
  if (isSpreadsheetErrorValue(linearEqualities)) return linearEqualities;
  return { linearInequalities, linearEqualities };
}
