/**
 * VSTACK and HSTACK given an argument that is one error value (`1/0`, `NA()`) answer that error alone,
 * as Excel records (`VSTACK(7,1/0)` is #DIV/0!, `VSTACK(NA(),1/0)` #N/A); an error inside an array
 * (`{#N/A}`) or in a referenced cell is a cell of the stacked table.
 */

import { soleErrorOf } from "./soleError";
import type { SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";

/** A stack argument as read: its table, and whether it was one value rather than a reference or an array. */
export interface StackArgument {
  readonly table: CellArray;
  readonly oneValue: boolean;
}

/** The error of the first argument that is one value and an error; null when there is none. */
export function stackScalarError(stackArgs: readonly StackArgument[]): SpreadsheetError | null {
  const failing = stackArgs.find((stackArg) => stackArg.oneValue && soleErrorOf(stackArg.table) !== null);
  return failing ? soleErrorOf(failing.table) : null;
}
