/**
 * PIVOTSHOWAS: not an Excel function. A table drawn as a pivot table draws it (PIVOTBY or GROUPBY with field
 * headers shown and a subtotal for every field but the last), with one value field shown as Excel's Show
 * Values As shows it against a base field: Running Total In, Difference From or % Difference From. The
 * pivot tables of a sheet are drawn through it. The rules live in pivotShowAsTable.ts and pivotBaseShowAs.ts.
 */

import { functionRegistry, numberArgumentAt, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { isSoleReference } from "../spillCandidate";
import { RELATIVE_BASE_ITEMS } from "../pivotSpec";
import { isBaseShowValuesAs } from "../pivotOptions";
import { isLeftOut, tableArgKeepingBlanks } from "./table-args";
import { tableShownAgainstBase, type ShowAsRequest } from "./pivotShowAsTable";
import type { DrawnShape } from "./pivotDrawnAxes";
import type { BaseItemChoice } from "./pivotBaseShowAs";

const SHAPE_AT = 1;
const VALUE_AT = 4;
const SHOW_AS_AT = 5;
const FIELD_AT = 6;
const ITEM_AT = 7;

/** A count argument: a whole number at least `least`, or #VALUE!. */
function countAt(args: string[], context: FunctionContext, index: number, least: number): number | SpreadsheetError {
  const read = numberArgumentAt(context, args, index);
  if (isSpreadsheetErrorValue(read)) return read;
  return Number.isInteger(read) && read >= least ? read : VALUE_ERROR;
}

/** row_fields, col_fields and value_fields, or the first error among them. */
function shapeOf(args: string[], context: FunctionContext): DrawnShape | SpreadsheetError {
  const [rowFields, columnFields, valueFields] = [
    countAt(args, context, SHAPE_AT, 1),
    countAt(args, context, SHAPE_AT + 1, 0),
    countAt(args, context, SHAPE_AT + 2, 1),
  ];
  if (isSpreadsheetErrorValue(rowFields)) return rowFields;
  if (isSpreadsheetErrorValue(columnFields)) return columnFields;
  return isSpreadsheetErrorValue(valueFields) ? valueFields : { rowFields, columnFields, valueFields };
}

/** base_item: `(previous)`, `(next)` or an item; null when left out, which Running Total In alone allows. */
function baseItemOf(args: string[], context: FunctionContext): BaseItemChoice | null | SpreadsheetError {
  if (isLeftOut(args, ITEM_AT)) return null;
  const item = context.evaluateFormula(args[ITEM_AT] ?? "");
  if (isSpreadsheetErrorValue(item)) return item;
  if (item === RELATIVE_BASE_ITEMS[0]) return { kind: "previous" };
  return item === RELATIVE_BASE_ITEMS[1] ? { kind: "next" } : { kind: "item", item };
}

/** value, show_as, base_field and base_item, or the error one of them is. */
function requestOf(args: string[], context: FunctionContext): ShowAsRequest | SpreadsheetError {
  const value = countAt(args, context, VALUE_AT, 1);
  const showAs = context.evaluateFormula(args[SHOW_AS_AT] ?? "");
  const field: CellValue = context.evaluateFormula(args[FIELD_AT] ?? "");
  const item = baseItemOf(args, context);
  const failed = [value, showAs, field, item].find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  if (isSpreadsheetErrorValue(value) || isSpreadsheetErrorValue(item) || !isBaseShowValuesAs(showAs)) return VALUE_ERROR;
  return item === null && showAs !== "runningTotalIn" ? VALUE_ERROR : { value, showAs, field, item };
}

/** The pivot argument with its blank cells kept: a reference's (`E1#`, `E1:H7`) as the range holds them, a call's as it answers them. */
function pivotArgument(args: string[], context: FunctionContext): CellArray {
  const arg = (args[0] ?? "").trim();
  return isSoleReference(arg) && context.getRangeGrid ? context.getRangeGrid(arg) : tableArgKeepingBlanks(args, context, 0);
}

// PIVOTSHOWAS(pivot, row_fields, col_fields, value_fields, value, show_as, base_field, [base_item])
const pivotShowAsHandler: FunctionHandler = (args, context) => {
  const table = pivotArgument(args, context);
  const corner = table[0]?.[0];
  if (table.length === 1 && (table[0]?.length ?? 0) === 1 && isSpreadsheetErrorValue(corner)) return corner;
  const shape = shapeOf(args, context);
  if (isSpreadsheetErrorValue(shape)) return shape;
  const request = requestOf(args, context);
  return isSpreadsheetErrorValue(request) ? request : tableShownAgainstBase(table, shape, request);
};

functionRegistry.register({
  name: "PIVOTSHOWAS",
  handler: pivotShowAsHandler,
  minArgs: 7,
  maxArgs: 8,
  description:
    'A table drawn as a pivot table draws it (PIVOTBY or GROUPBY, field headers shown, a subtotal for every field but the last) with value field `value` shown as Excel\'s Show Values As shows it against base_field: "runningTotalIn", "differenceFrom" or "percentDifferenceFrom" from base_item (an item, "(previous)" or "(next)"); cells that total across the base field, and the base item\'s own, are blank; spills (not an Excel function)',
  examples: [
    'PIVOTSHOWAS(PIVOTBY(A1:A100,B1:B100,C1:C100,SUM,3,1,,1),1,1,1,1,"runningTotalIn","Month")',
    'PIVOTSHOWAS(GROUPBY(A1:A100,C1:C100,SUM,3,1),1,0,1,1,"differenceFrom","Month","(previous)")',
  ],
  category: "Lookup & Reference",
  spills: true,
});
