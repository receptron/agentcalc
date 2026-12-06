/**
 * Reading the arguments of the functions that take tables: a table (a range as `=A1:B3` reads it,
 * a spilling call's table, or one value as a 1×1 table), and numbers and flags that may be left out.
 */

import { flagArgument, answersTable, requiredArg, type FunctionContext } from "../registry";
import { rowsOfRange } from "../cellArray";
import { dayFirst, toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, NA_ERROR, spreadsheetError, type SpreadsheetError } from "../spreadsheet-errors";
import { isFormulaError } from "../formulaError";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import type { CellArray, CellValue } from "../types";

export type Read<T> = T | SpreadsheetError;

export const isLeftOut = (args: string[], index: number): boolean => index >= args.length || args[index]?.trim() === "";

/** A table argument, a single value read by `readValue` as a 1×1 table. */
function tableArgReading(args: string[], context: FunctionContext, index: number, readValue: (arg: string) => CellValue): CellArray {
  const arg = requiredArg(context, args, index);
  if (answersTable(arg) && context.getRangeGrid) return context.getRangeGrid(arg);
  const rows = isSoleRangeReference(arg) && context.getRangeValuesRaw ? rowsOfRange(arg, context.getRangeValuesRaw) : null;
  return rows ?? [[readValue(arg)]];
}

/** A table argument. */
export const tableArg = (args: string[], context: FunctionContext, index: number): CellArray =>
  tableArgReading(args, context, index, (arg) => context.evaluateFormula(arg));

/** A table argument's cells; a reference's blank cells stay blank rather than reading as 0. */
export function cellGrid(args: string[], context: FunctionContext, index: number): CellArray {
  const arg = requiredArg(context, args, index).trim();
  return isSoleReference(arg) && context.getRangeGrid ? context.getRangeGrid(arg) : tableArg(args, context, index);
}

/** A table argument whose single value is a cell among the others even when its calculation fails:
 *  `HSTACK(A1:A2,1/0)` keeps #DIV/0! beside A1, as it keeps `NA()`. */
export const placedTableArg = (args: string[], context: FunctionContext, index: number): CellArray =>
  tableArgReading(args, context, index, (arg) => valueOrError(arg, context));

/** The value of `arg`, a calculation that fails (`1/0` throws where `NA()` answers) as its error value. */
export function valueOrError(arg: string, context: FunctionContext): CellValue {
  try {
    return context.evaluateFormula(arg);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

export const numberArg = (args: string[], context: FunctionContext, index: number): Read<number> =>
  toScalarNumber(context.evaluateFormula(requiredArg(context, args, index)), dayFirst(context));

/** A number that may be left out: `fallback` then. */
export const optionalNumberArg = (args: string[], context: FunctionContext, index: number, fallback: number): Read<number> =>
  isLeftOut(args, index) ? fallback : numberArg(args, context, index);

/** Numbers that may be left out (`[fallback]` then): one value, or each cell of a range or array in order. */
export function optionalNumbersArg(args: string[], context: FunctionContext, index: number, fallback: number): Read<number[]> {
  if (isLeftOut(args, index)) return [fallback];
  const arg = requiredArg(context, args, index);
  if (answersTable(arg) || isSoleRangeReference(arg))
    return allRead(
      tableArg(args, context, index)
        .flat()
        .map((value) => toScalarNumber(value, dayFirst(context))),
    );
  const one = numberArg(args, context, index);
  return isSpreadsheetErrorValue(one) ? one : [one];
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
