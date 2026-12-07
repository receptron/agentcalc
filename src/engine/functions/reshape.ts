/**
 * TOCOL, TOROW, WRAPROWS, WRAPCOLS and EXPAND, which answer a table and spill it. The rules live
 * in reshapeMath.ts; this file reads the arguments. TOCOL / TOROW read a reference's blank cells
 * as blanks when told to leave them out, and as `=A1` reads them (0) otherwise.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { expandTable, ignoredCells, vectorOf, wrapVector, type BlankAt } from "../reshapeMath";
import { fitsInSheet } from "../cellArray";
import { parseRangeBounds } from "../formulaRefs";
import { indexToColumn } from "../parser";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { BLANK_ELEMENT } from "../blankElement";
import { soleErrorOf } from "./soleError";
import { booleanArg, numberArg, optionalCountArg, optionalNumberArg, padArg, placedTableArg, tableArg } from "./table-args";

const LOOKUP = "Lookup & Reference";
const KEEP_ALL = 0;

const SINGLE_CELL = /^(.*!)?(\$?[A-Za-z]+\$?\d+)$/;

/** A table argument with which of its cells are blank: a reference's empty cells (read as "" and
 *  holding no formula, so a formula's "" is text), none in an array or a call's table. */
function tableWithBlanks(args: string[], context: FunctionContext, index: number): { table: CellArray; isBlankAt: BlankAt } {
  const arg = requiredArg(context, args, index).trim();
  const [, sheet = "", cell] = SINGLE_CELL.exec(arg) ?? [];
  const bounds = isSoleReference(arg) && context.getRangeGrid ? parseRangeBounds(cell === undefined ? arg : `${sheet}${cell}:${cell}`) : null;
  if (bounds === null || !context.getRangeGrid) return { table: tableArg(args, context, index), isBlankAt: () => false };
  const table = context.getRangeGrid(arg);
  const refAt = (row: number, col: number): string => `${bounds.sheetPrefix}${indexToColumn(bounds.startCol + col)}${bounds.startRow + row}`;
  return { table, isBlankAt: (row, col) => table[row]?.[col] === "" && (context.cellFormula?.(refAt(row, col)) ?? null) === null };
}

const vectorHandler =
  (asColumn: boolean): FunctionHandler =>
  (args, context) => {
    const ignoreNumber = optionalNumberArg(args, context, 1, KEEP_ALL);
    if (isSpreadsheetErrorValue(ignoreNumber)) return ignoreNumber;
    const ignore = ignoredCells(ignoreNumber);
    if (ignore === null) return VALUE_ERROR;
    const byColumn = booleanArg(args, context, 2);
    if (typeof byColumn !== "boolean") return byColumn;
    const { table, isBlankAt } = ignore.blanks ? tableWithBlanks(args, context, 0) : { table: tableArg(args, context, 0), isBlankAt: () => false };
    const cells = vectorOf(table, ignore, byColumn, isBlankAt);
    if (!Array.isArray(cells)) return cells;
    if (!(asColumn ? fitsInSheet(cells.length, 1) : fitsInSheet(1, cells.length))) return NUM_ERROR;
    return asColumn ? cells.map((cell) => [cell]) : [cells];
  };

const wrapHandler =
  (byColumn: boolean): FunctionHandler =>
  (args, context) => {
    const table = tableArg(args, context, 0);
    const tableError = soleErrorOf(table);
    if (tableError) return tableError;
    const count = numberArg(args, context, 1);
    if (isSpreadsheetErrorValue(count)) return count;
    return wrapVector(table, count, padArg(args, context, 2), byColumn);
  };

const expandHandler: FunctionHandler = (args, context) => {
  const table = placedTableArg(args, context, 0);
  const tableError = soleErrorOf(table);
  if (tableError) return tableError;
  const rows = optionalCountArg(args, context, 1);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const columns = optionalCountArg(args, context, 2);
  if (isSpreadsheetErrorValue(columns)) return columns;
  return expandTable(table, rows, columns, expandPad(args, context));
};

const EXPAND_PAD = 3;

/** EXPAND's pad_with: written empty (`EXPAND({2;1},3,1,)`) or a blank cell, a blank element, which a spill
 *  shows as 0 and COUNT skips, as Excel records; left out, #N/A. */
function expandPad(args: string[], context: FunctionContext): CellValue {
  const written = args.length > EXPAND_PAD ? (args[EXPAND_PAD]?.trim() ?? "") : null;
  if (written === "" || (written !== null && context.isBlankReference?.(written) === true)) return BLANK_ELEMENT;
  return padArg(args, context, EXPAND_PAD);
}

interface ReshapeFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  readsTrailingEmpty?: boolean;
}

const DEFINITIONS: ReshapeFunction[] = [
  {
    name: "TOCOL",
    handler: vectorHandler(true),
    minArgs: 1,
    maxArgs: 3,
    description: "Returns the cells of an array as one column (ignore 1 blanks, 2 errors, 3 both; by column with TRUE)",
    examples: ["TOCOL(A1:C3)", "TOCOL(A1:C3, 1)"],
  },
  {
    name: "TOROW",
    handler: vectorHandler(false),
    minArgs: 1,
    maxArgs: 3,
    description: "Returns the cells of an array as one row (ignore 1 blanks, 2 errors, 3 both; by column with TRUE)",
    examples: ["TOROW(A1:C3)", "TOROW(A1:C3, 1, TRUE)"],
  },
  {
    name: "WRAPROWS",
    handler: wrapHandler(false),
    minArgs: 2,
    maxArgs: 3,
    description: "Wraps a row or column into rows of a given length, padding the last",
    examples: ["WRAPROWS(A1:A10, 3)", 'WRAPROWS(A1:A10, 3, "")'],
  },
  {
    name: "WRAPCOLS",
    handler: wrapHandler(true),
    minArgs: 2,
    maxArgs: 3,
    description: "Wraps a row or column into columns of a given length, padding the last",
    examples: ["WRAPCOLS(A1:A10, 3)"],
  },
  {
    name: "EXPAND",
    handler: expandHandler,
    minArgs: 2,
    maxArgs: 4,
    readsTrailingEmpty: true,
    description: "Expands an array to the given rows and columns, padding the new cells",
    examples: ["EXPAND(A1:B2, 3, 3)", "EXPAND(A1:B2, 3, 3, 0)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: LOOKUP, spills: true }));
