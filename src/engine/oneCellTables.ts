/**
 * When a one-cell answer is a table rather than its value. A cell shows such a table as its value,
 * so the engine holds it as one (`normalizedValue`), but Excel's TYPE answers 64 for it: only a read
 * that asks for the shape (`EvaluatorContext.keepsOneCellTable`) keeps it.
 */

import { isWrittenArrayConstant } from "./arrayExpression";
import { isCellArray, normalizedValue } from "./cellArray";
import { stripOuterParens } from "./outerParens";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

// Excel functions whose answer is always an array, never a reference: a one-cell answer is a
// one-element array. Functions that may answer a reference (INDEX, XLOOKUP, OFFSET, TAKE, ROW, …)
// and this engine's own functions are left out, so TYPE reads their one-cell answer as its value.
const ARRAY_ANSWERING_FUNCTIONS = new Set([
  "BYCOL",
  "BYROW",
  "EXPAND",
  "FILTER",
  "FREQUENCY",
  "GROUPBY",
  "GROWTH",
  "HSTACK",
  "LINEST",
  "LOGEST",
  "MAKEARRAY",
  "MAP",
  "MINVERSE",
  "MMULT",
  "MODE.MULT",
  "MUNIT",
  "PIVOTBY",
  "RANDARRAY",
  "REGEXEXTRACT",
  "SCAN",
  "SEQUENCE",
  "SORT",
  "SORTBY",
  "TEXTSPLIT",
  "TOCOL",
  "TOROW",
  "TRANSPOSE",
  "TREND",
  "UNIQUE",
  "VSTACK",
  "WRAPCOLS",
  "WRAPROWS",
]);

// LET answers what its calculation answers, and a name's held value is what was bound to it: a one-cell
// table either is handed is passed on as a table, a value as a value.
const SHAPE_PASSING_FUNCTIONS = new Set(["LET", "LET.VALUE"]);

/** Whether a table `functionName` answers is an array even with one cell. */
export const answersArray = (functionName: string): boolean => ARRAY_ANSWERING_FUNCTIONS.has(functionName.toUpperCase());

// Functions answering part of their first argument: a reference's part where it is a reference, an array's otherwise.
const SLICING_FUNCTIONS = new Set(["TAKE", "DROP", "CHOOSEROWS", "CHOOSECOLS"]);

const slicesTable = (source: string, isHeldTable: (text: string) => boolean): boolean => {
  const unbracketed = stripOuterParens(source.trim());
  return isWrittenArrayConstant(unbracketed) || isHeldTable(unbracketed);
};

/** Whether a one-cell table `functionName` answers is kept as a table where the shape is asked for: an
 *  array function's always, a slice of an array constant or of a name holding a table (`isHeldTable`), and
 *  LET's or a held value's when it was handed one. */
export const keepsOneCellAnswer = (functionName: string, args: readonly string[] = [], isHeldTable: (text: string) => boolean = () => false): boolean =>
  answersArray(functionName) ||
  SHAPE_PASSING_FUNCTIONS.has(functionName.toUpperCase()) ||
  (SLICING_FUNCTIONS.has(functionName.toUpperCase()) && slicesTable(args[0] ?? "", isHeldTable));

// A one-cell error is left as the error: a function handed an error answers it, not an array of it
// (`TYPE(EXPAND(1/0,1))` is 16), and where Excel would keep it an array TYPE answers as before.
const isOneCellTable = (value: FormulaValue): boolean =>
  isCellArray(value) && value.length === 1 && value[0]?.length === 1 && !isSpreadsheetErrorValue(value[0][0]);

/** `value` as the calculator holds it (`normalizedValue`), except that a one-cell table not holding
 *  an error stays a table when `keepsOneCell`. */
export const answerKeepingOneCell = (value: FormulaValue, keepsOneCell: boolean): FormulaValue =>
  keepsOneCell && isOneCellTable(value) ? value : normalizedValue(value);
