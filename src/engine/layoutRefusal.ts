/**
 * A value too large to lay out (functions/completeRows.ts): a reference read as an array value, one place per cell,
 * or a table built element by element over one. Every place would be laid out before anything reads it, so the value
 * answers the layout cap's #NUM! instead. A read that keeps only the stored cells (numbers only, or blanks skipped)
 * is bounded by them and goes ahead. Pure.
 */

import type { CellArea } from "./cellArea";
import type { TableShape } from "./arrayExpression";
import { FormulaError } from "./formulaError";
import { isTooLargeToLayOut } from "./functions/completeRows";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

/** What a read of a range keeps: only its numbers, or every cell, blanks perhaps skipped. */
interface ReadKind {
  numericOnly: boolean;
  skipBlanks?: boolean;
}

/** The answer of a value refused for its size: the cap's #NUM!. */
export const LAYOUT_REFUSAL: SpreadsheetError = NUM_ERROR;

/** Whether a table of `shape` holds more places than the engine lays out. */
export const refusesTable = ({ rows, columns }: TableShape): boolean => isTooLargeToLayOut(rows, columns);

/** Whether reading `area` as `kind` keeps one value per place, blank ones included. */
const keepsEveryPlace = (kind: ReadKind): boolean => !kind.numericOnly && kind.skipBlanks !== true;

/** Whether reading `area` as `kind` would lay out more places than the engine lays out. */
export const refusesAreaRead = ({ firstRow, lastRow, firstCol, lastCol }: CellArea, kind: ReadKind): boolean =>
  keepsEveryPlace(kind) && refusesTable({ rows: lastRow - firstRow + 1, columns: lastCol - firstCol + 1 });

/** The failure a read refused by `refusesAreaRead` throws, answering `LAYOUT_REFUSAL`. */
export const areaReadRefusal = (range: string): FormulaError => new FormulaError("unknown", LAYOUT_REFUSAL.code, `Too large to lay out: ${range}`);
