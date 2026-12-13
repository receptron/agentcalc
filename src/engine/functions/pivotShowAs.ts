/**
 * PIVOTSHOWAS: not an Excel function. A table drawn as a pivot table draws it (PIVOTBY or GROUPBY with field
 * headers shown and a subtotal for every field but the last), with one value field shown as Excel's Show
 * Values As shows it against a base field: Running Total In, Difference From or % Difference From. The
 * pivot tables of a sheet are drawn through it. The rules live in pivotShowAsTable.ts and pivotBaseShowAs.ts.
 */

import { functionRegistry, numberOrError, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { EMPTY_ARGUMENT_NUMBER, isWrittenEmpty } from "../emptyArgumentNumber";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { isSoleReference } from "../spillCandidate";
import { RELATIVE_BASE_ITEMS } from "../pivotSpec";
import { isBaseShowValuesAs } from "../pivotOptions";
import { isLeftOut, tableArgKeepingBlanks } from "./table-args";
import { tableShownAgainstBase, type ShowAsRequest } from "./pivotShowAsTable";
import type { DrawnShape } from "./pivotDrawnAxes";
import type { BaseItemChoice } from "./pivotBaseShowAs";

const COUNTS_AT = 1;
const SHOW_AS_AT = 5;
const FIELD_AT = 6;
const ITEM_AT = 7;
/** The least each count may be: row_fields, col_fields, value_fields, then value (1-based). */
const COUNT_LEAST = [1, 0, 1, 1] as const;

/** The arguments after the pivot as written, none of them an error; a count not read as a number is its #VALUE!. */
interface ArgumentsRead {
  counts: (number | SpreadsheetError)[];
  showAs: CellValue;
  field: CellValue;
  item: BaseItemChoice | null;
}

/** base_item: `(previous)`, `(next)` or an item; null when left out, which Running Total In alone allows. */
function baseItemOf(args: string[], context: FunctionContext): BaseItemChoice | null | SpreadsheetError {
  if (isLeftOut(args, ITEM_AT)) return null;
  const item = context.evaluateFormula(args[ITEM_AT] ?? "");
  if (isSpreadsheetErrorValue(item)) return item;
  if (item === RELATIVE_BASE_ITEMS[0]) return { kind: "previous" };
  return item === RELATIVE_BASE_ITEMS[1] ? { kind: "next" } : { kind: "item", item };
}

/** A count as written: 0 when written empty, else its value, read as a number only once no argument is an error. */
function countWritten(args: string[], context: FunctionContext, index: number): CellValue {
  const arg = requiredArg(context, args, index);
  return isWrittenEmpty(arg) ? EMPTY_ARGUMENT_NUMBER : context.evaluateFormula(arg);
}

/** Every argument after the pivot, or the first that is an error: an error is answered before any argument is judged. */
function argumentsRead(args: string[], context: FunctionContext): ArgumentsRead | SpreadsheetError {
  const written = COUNT_LEAST.map((_, place) => countWritten(args, context, COUNTS_AT + place));
  const showAs = context.evaluateFormula(args[SHOW_AS_AT] ?? "");
  const field: CellValue = context.evaluateFormula(args[FIELD_AT] ?? "");
  const item = baseItemOf(args, context);
  const failed = [...written, showAs, field, item].find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  const counts = written.map((value) => numberOrError(value, context));
  return isSpreadsheetErrorValue(item) ? item : { counts, showAs, field, item };
}

const isCount = (count: number | SpreadsheetError, place: number): count is number =>
  typeof count === "number" && Number.isInteger(count) && count >= (COUNT_LEAST[place] ?? 1);

/** The pivot's shape and what to show, or #VALUE! for a count, a show_as or a missing base_item that is no such thing. */
function shapeAndRequest(read: ArgumentsRead): { shape: DrawnShape; request: ShowAsRequest } | SpreadsheetError {
  const counts = read.counts.filter(isCount);
  const [rowFields = 0, columnFields = 0, valueFields = 0, value = 0] = counts;
  const { showAs, field, item } = read;
  if (counts.length !== read.counts.length || !isBaseShowValuesAs(showAs)) return VALUE_ERROR;
  if (item === null && showAs !== "runningTotalIn") return VALUE_ERROR;
  return { shape: { rowFields, columnFields, valueFields }, request: { value, showAs, field, item } };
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
  const read = argumentsRead(args, context);
  const judged = isSpreadsheetErrorValue(read) ? read : shapeAndRequest(read);
  return isSpreadsheetErrorValue(judged) ? judged : tableShownAgainstBase(table, judged.shape, judged.request);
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
