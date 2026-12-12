/**
 * Reading the arguments MERGE, MERGEASOF and MERGE.INTERVAL share: keys (one, or an array or range of them), the two
 * tables with their key columns, and the suffixes; and MERGE's indicator and validate.
 */

import { answersTable, requiredArg, type FunctionContext } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { isSoleRangeReference } from "../spillCandidate";
import type { CellValue } from "../types";
import { allRead, cellGrid, isLeftOut, type Read } from "./table-args";
import { indicatorName } from "./table-merge-indicator";
import { PANDAS_SUFFIXES, type MergeSide, type Suffixes } from "./table-merge-math";
import { validationNamed, type MergeValidation } from "./table-merge-validate";

/** A key: a 1-based column number within the header, or a header's text that one column has (pandas refuses a key label that is not unique). */
export function keyColumn(key: CellValue, header: readonly CellValue[]): Read<number> {
  if (isSpreadsheetErrorValue(key)) return key;
  if (typeof key === "number") return Number.isInteger(key) && key >= 1 && key <= header.length ? key - 1 : VALUE_ERROR;
  const column = typeof key === "string" ? header.indexOf(key) : -1;
  return column >= 0 && header.lastIndexOf(key) === column ? column : VALUE_ERROR;
}

/** The argument's values: one value, or each cell of an array or range in reading order, blank cells blank. */
export function valuesArg(args: string[], context: FunctionContext, index: number): CellValue[] {
  const arg = requiredArg(context, args, index);
  return answersTable(arg) || isSoleRangeReference(arg) ? cellGrid(args, context, index).flat() : [context.evaluateFormula(arg)];
}

/** One side of the join: its header row, body and key columns. */
export function sideArg(args: string[], context: FunctionContext, tableAt: number, keys: CellValue[]): Read<MergeSide> {
  const [header = [], ...body] = cellGrid(args, context, tableAt);
  const columns = allRead(keys.map((key) => keyColumn(key, header)));
  return isSpreadsheetErrorValue(columns) ? columns : { header, body, keys: columns };
}

/** A suffix: text as written, a number as its text, blank for none (pandas' None); a logical #VALUE!. */
function suffixOf(value: CellValue): Read<string> {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "string" || typeof value === "number") return String(value);
  return VALUE_ERROR;
}

/** The suffixes at `index`: two values, `_x` and `_y` when left out, as pandas'. */
export function suffixesArg(args: string[], context: FunctionContext, index: number): Read<Suffixes> {
  if (isLeftOut(args, index)) return PANDAS_SUFFIXES;
  const suffixes = allRead(valuesArg(args, context, index).map(suffixOf));
  if (isSpreadsheetErrorValue(suffixes)) return suffixes;
  const [left, right] = suffixes;
  return suffixes.length === PANDAS_SUFFIXES.length && left !== undefined && right !== undefined ? [left, right] : VALUE_ERROR;
}

/** MERGE's indicator at `index`: none when left out, else as indicatorName reads it. */
export const indicatorArg = (args: string[], context: FunctionContext, index: number): Read<string | null> =>
  isLeftOut(args, index) ? null : indicatorName(context.evaluateFormula(requiredArg(context, args, index)));

/** MERGE's validate at `index`: no check (pandas' many_to_many) when left out; a name pandas does not know is #VALUE!. */
export function validateArg(args: string[], context: FunctionContext, index: number): Read<MergeValidation> {
  if (isLeftOut(args, index)) return "many_to_many";
  const value = context.evaluateFormula(requiredArg(context, args, index));
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? validationNamed(value) : null) ?? VALUE_ERROR;
}
