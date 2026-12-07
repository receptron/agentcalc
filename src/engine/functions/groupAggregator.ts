import type { FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { groupCell } from "./groupCell";
import { shapedValueOf, tableCallee } from "./let-lambda";

/** GROUPBY's and PIVOTBY's function argument: one of one parameter is given a group's values; failing that,
 *  one of two (PERCENTOF, LAMBDA(x,y,…)) is given them and the values they are a share of. Its answer is
 *  read with its shape, so `groupCell` can tell a one-cell array from a value. */
export function groupAggregatorFor(arg: string, context: FunctionContext): ((values: CellArray, whole: CellArray) => CellValue) | SpreadsheetError {
  const ofOne = tableCallee(arg, 1, context, shapedValueOf);
  if (!isSpreadsheetErrorValue(ofOne)) return (values) => groupCell(ofOne([values]));
  const ofTwo = tableCallee(arg, 2, context, shapedValueOf);
  return isSpreadsheetErrorValue(ofTwo) ? ofOne : (values, whole) => groupCell(ofTwo([values, whole]));
}
