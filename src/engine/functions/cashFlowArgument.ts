/**
 * How NPV, IRR and MIRR tell a cash-flow argument read as a range from one evaluated as a value: a reference as
 * rangeOperands.ts reads one, a union, or a formula answering a table is read as a range; anything else, a range
 * operator decided by a value included (`IF(TRUE,5):B2`, `A1:5`), is evaluated.
 */

import { cellsOf } from "../cellArray";
import { formulaTokens } from "../formulaTokens";
import { wholeReference } from "../rangeOperands";
import { isUnion } from "../referenceAreas";
import { answersTable, rawRangeReader, toNumber, type FunctionContext } from "../registry";
import { SPREADSHEET_ERRORS } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** Whether a cash-flow argument is read as a range rather than evaluated. */
export const readsAsRange = (arg: string): boolean => wholeReference(formulaTokens(arg, SPREADSHEET_ERRORS)) !== null || isUnion(arg) || answersTable(arg);

/** IRR's and MIRR's values: every cell (to tell one error value) and the numbers among them. */
export interface CashFlowCells {
  readonly cells: CellValue[];
  readonly numbers: number[];
}

/** The cells of a values argument: a range's as the range readers give them, else what the argument evaluates to. */
export function cashFlowCells(arg: string, context: FunctionContext): CashFlowCells {
  if (readsAsRange(arg)) return { cells: rawRangeReader(context)(arg), numbers: context.getRangeValues(arg).map(toNumber) };
  const cells = cellsOf(context.evaluateValue ? context.evaluateValue(arg) : context.evaluateFormula(arg));
  return { cells, numbers: cells.filter((cell): cell is number => typeof cell === "number") };
}
