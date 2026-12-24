/**
 * Reading the arguments of the functions that take tables: a table (a range as `=A1:B3` reads it,
 * a spilling call's table, or one value as a 1×1 table), and numbers and flags that may be left out.
 */

import { numberArgumentAt, flagArgument, answersTable, isFunctionValueName, requiredArg, type FunctionContext } from "../registry";
import { isBareFunctionName } from "../functionValues";
import { parseRangeBounds } from "../formulaRefs";
import { rowsOfRange } from "../cellArray";
import { toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { failureAsValue } from "../argumentFailure";
import { soleErrorOf } from "./soleError";
import { referenceBlanksMarked } from "./boundBlank";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import type { CellArray, CellValue } from "../types";
import { blockCompleteRows, type CellBlock } from "./cellBlock";
import { gridUnlessOversized } from "./oversizedBlock";
import { blankElementRead } from "../blankElement";
import type { CompleteRows } from "./completeRows";

export type Read<T> = T | SpreadsheetError;

export const isLeftOut = (args: string[], index: number): boolean => index >= args.length || args[index]?.trim() === "";

/** How a table argument that is a call is read: its blank elements as 0, or kept (blankElement.ts). */
type CalledTableReading = (context: FunctionContext) => ((call: string) => CellValue[][]) | undefined;

const calledTable: CalledTableReading = (context) => context.getRangeGrid;

const calledTableKeepingBlanks: CalledTableReading = (context) => context.getCalledTableKeepingBlanks ?? context.getRangeGrid;

/** A table argument, a single value read by `readValue` as a 1×1 table. */
function tableArgReading(
  args: string[],
  context: FunctionContext,
  index: number,
  readValue: (arg: string) => CellValue,
  readsCall: CalledTableReading = calledTable,
): CellArray {
  const arg = requiredArg(context, args, index);
  const readCall = readsCall(context);
  if (answersTable(arg) && readCall) return readCall(arg);
  const rows = isSoleRangeReference(arg) && context.getRangeValuesRaw ? rowsOfRange(arg, context.getRangeValuesRaw) : null;
  return rows ?? [[readValue(arg)]];
}

/** Whether a table argument is read as one value: neither a reference (`A1`, `A1:B2`) nor an array or a
 *  call that may answer one (`{#N/A}`, `INDEX(A1:B2,1)`), as `7`, `1/0` and `NA()` are. */
export const isOneValueArgument = (arg: string): boolean => !isSoleReference(arg) && !answersTable(arg);

/** A table argument. */
export const tableArg = (args: string[], context: FunctionContext, index: number): CellArray =>
  tableArgReading(args, context, index, (arg) => (context.evaluateOrFail ?? context.evaluateFormula)(arg));

/** A table argument, a call's blank elements kept (TAKE, SORT): only for a function that passes them on. */
export const tableArgKeepingBlanks = (args: string[], context: FunctionContext, index: number): CellArray =>
  tableArgReading(args, context, index, (arg) => (context.evaluateOrFail ?? context.evaluateFormula)(arg), calledTableKeepingBlanks);

/** An argument's cells, row by row, as a reference's: a call's blank elements (TAKE, DROP) as the blank cells a
 *  reference reads as "". */
export function cellGridOf(arg: string, context: FunctionContext): CellValue[][] | undefined {
  const kept = answersTable(arg) ? context.getCalledTableKeepingBlanks?.(arg) : undefined;
  return kept?.map((row) => row.map((value) => blankElementRead(value, "text"))) ?? context.getRangeGrid?.(arg);
}

/** Whether `arg` is read as cells: a function's bare name (`DAYS360`) is spelled like an address but is a value. */
export const isGridReference = (arg: string): boolean => isSoleReference(arg) && !isBareFunctionName(arg, isFunctionValueName);

/** Whether `arg` reads as cells and names one cell: `A1`, `Sheet1!A1`, or a range from a cell to itself (`A1:A1`). */
export function isOneCellReference(arg: string): boolean {
  if (!isGridReference(arg)) return false;
  if (!arg.slice(arg.lastIndexOf("!") + 1).includes(":")) return true;
  const bounds = parseRangeBounds(arg);
  return bounds !== null && bounds.startCol === bounds.endCol && bounds.startRow === bounds.endRow;
}

/** A table argument's cells; a reference's blank cells stay blank rather than reading as 0. */
export function cellGrid(args: string[], context: FunctionContext, index: number): CellArray {
  const arg = requiredArg(context, args, index).trim();
  return isGridReference(arg) && context.getRangeGrid ? context.getRangeGrid(arg) : tableArg(args, context, index);
}

/** A table argument as `cellGrid` reads it, except a reference too large to lay out, kept as its stored cells. */
export function cellGridUnlessOversized(args: string[], context: FunctionContext, index: number): CellBlock {
  const arg = requiredArg(context, args, index).trim();
  const bounds = isGridReference(arg) ? parseRangeBounds(arg) : null;
  const size = bounds && { rows: Math.abs(bounds.endRow - bounds.startRow) + 1, columns: Math.abs(bounds.endCol - bounds.startCol) + 1 };
  return gridUnlessOversized(
    size,
    () => context.getSparseRangeValues?.(arg),
    () => cellGrid(args, context, index),
  );
}

/** A table argument as `cellGrid` reads it, except that a reference reaching past the sheet is kept as its stored
 *  cells rather than laid out: a block of billions of blank places would not fit in an array. */
export function cellBlock(args: string[], context: FunctionContext, index: number): CellBlock {
  const arg = requiredArg(context, args, index).trim();
  const sparse = isGridReference(arg) ? context.getSparseRangeValues?.(arg) : null;
  return sparse ?? cellGrid(args, context, index);
}

/** The complete numeric rows (completeRows.ts) of the table argument at `index`, read as `cellBlock` reads it. */
export const completeRowsArg = (args: string[], context: FunctionContext, index: number): Read<CompleteRows> =>
  blockCompleteRows(cellBlock(args, context, index));

/** `cellGrid`, except that an argument other than a reference answering one error answers that error. */
export function cellGridOrError(args: string[], context: FunctionContext, index: number): CellArray | SpreadsheetError {
  const grid = cellGrid(args, context, index);
  const arg = requiredArg(context, args, index).trim();
  return isGridReference(arg) ? grid : (soleErrorOf(grid) ?? grid);
}

/** A table argument with its blanks kept, whether they come from a reference or from a call such as TAKE. */
export const cellGridKeepingBlanks = (args: string[], context: FunctionContext, index: number): CellArray =>
  isSoleReference((args[index] ?? "").trim()) ? cellGrid(args, context, index) : tableArgKeepingBlanks(args, context, index);

/** A reference's cells, its blank cells as blank elements and its empty text ("" a formula answers) left as "", so a
 *  reader that takes a blank cell for no value does not take text for one; undefined for any other argument. */
export function referenceCellsBlanksMarked(arg: string, context: FunctionContext): CellArray | undefined {
  if (!isGridReference(arg)) return undefined;
  const cells = context.getRangeGridCells?.(arg) ?? (context.getRangeGrid ? { grid: context.getRangeGrid(arg), emptyText: new Set<number>() } : undefined);
  return cells === undefined ? undefined : referenceBlanksMarked(cells.grid, cells.emptyText);
}

/** Argument `index` as `read` gives it, except that a reference is read with its blank cells marked: a "" written in
 *  the formula, or in a table a call answers, is text (a call answers a blank element for a blank cell). */
export function cellsBlanksMarked(args: string[], context: FunctionContext, index: number, read: TableRead): CellArray {
  return referenceCellsBlanksMarked((args[index] ?? "").trim(), context) ?? read(args, context, index);
}

type TableRead = (args: string[], context: FunctionContext, index: number) => CellArray;

/** A table argument whose single value is read even when its calculation fails: `EXPAND(1/0,2,2)`
 *  reads #DIV/0! as it reads `NA()`. */
export const placedTableArg = (args: string[], context: FunctionContext, index: number): CellArray =>
  tableArgReading(args, context, index, (arg) => valueOrError(arg, context));

/** `placedTableArg`, a call's blank elements kept (HSTACK): only for a function that passes them on. */
export const placedTableArgKeepingBlanks = (args: string[], context: FunctionContext, index: number): CellArray =>
  tableArgReading(args, context, index, (arg) => valueOrError(arg, context), calledTableKeepingBlanks);

/** The value of `arg`, a calculation that fails (`1/0` throws where `NA()` answers) as its error value. */
export const valueOrError = (arg: string, context: FunctionContext): CellValue => failureAsValue(context.evaluateFormula)(arg);

export const numberArg = (args: string[], context: FunctionContext, index: number): Read<number> => numberArgumentAt(context, args, index);

/** A number that may be left out: `fallback` then. */
export const optionalNumberArg = (args: string[], context: FunctionContext, index: number, fallback: number): Read<number> =>
  isLeftOut(args, index) ? fallback : numberArg(args, context, index);

/** Numbers that may be left out (`[fallback]` then): one value, or each cell of a range or array in order. */
export const optionalNumbersArg = (args: string[], context: FunctionContext, index: number, fallback: number): Read<number[]> =>
  isLeftOut(args, index) ? [fallback] : numbersArg(args, context, index);

/** Numbers: one value, or each cell of a range or array in reading order; the first that is no number is the answer. */
export const numbersArg = (args: string[], context: FunctionContext, index: number): Read<number[]> => allRead(numberCellsArg(args, context, index).flat());

/** Each cell read as a number, row by row: one value as a 1×1 table, or each cell of a range or array. */
export function numberCellsArg(args: string[], context: FunctionContext, index: number): Read<number>[][] {
  const arg = requiredArg(context, args, index);
  if (!answersTable(arg) && !isSoleRangeReference(arg)) return [[numberArg(args, context, index)]];
  return tableArg(args, context, index).map((row) => row.map((value) => toScalarNumber(value, context)));
}

/** A count that may be left out (TAKE's and DROP's): undefined then. */
export const optionalCountArg = (args: string[], context: FunctionContext, index: number): Read<number> | undefined =>
  isLeftOut(args, index) ? undefined : numberArg(args, context, index);

/** A flag that may be left out: `fallback` then. */
export function booleanArg(args: string[], context: FunctionContext, index: number, fallback = false): Read<boolean> {
  return isLeftOut(args, index) ? fallback : flagArgument(requiredArg(context, args, index), context);
}

/** The values read in argument order, or the first error among them. */
export function allRead<T>(values: Read<T>[]): T[] | SpreadsheetError {
  const failed = values.find((value): value is SpreadsheetError => isSpreadsheetErrorValue(value));
  return failed ?? values.filter((value): value is T => !isSpreadsheetErrorValue(value));
}

/** The pad_with argument at `index`, #N/A when it is left out. A calculation that fails pads with
 *  its error, as an error value does, rather than failing the whole table. */
export function padArg(args: string[], context: FunctionContext, index: number): CellValue {
  if ((args[index]?.trim() ?? "") === "") return NA_ERROR;
  return valueOrError(requiredArg(context, args, index), context);
}
