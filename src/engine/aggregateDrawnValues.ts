// AGGREGATE's reference form (functions 1–13) takes an argument that draws as the same argument bound by LET: calculated
// once, in written order, ahead of the call, and handed to the function as the values it answered.

import { renderOperand } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { DRAWS_A_CHART, keptCall } from "./computedRangeReads";
import { evaluatesAlike } from "./answersAlike";
import { functionRegistry } from "./registry";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { keepsReadingOf } from "./aggregateCalculated";
import { isBlankElement } from "./blankElement";
import { cellsOf, isCellArray } from "./cellArray";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

// A range, an error literal or a sheet name in the text may make it answer a reference, so it is read as written.
const REFERENCE_SIGN = /[:#!]/;

// Calls that answer a reference from no reference written: built from text.
const BUILDS_REFERENCE = "INDIRECT";

/** Whether `name` is a function the workbook defines, picking no argument: what it answers is a value, and the
 *  engine cannot tell whether it answers anew, so it is taken as drawing. */
function isWorkbookCall(name: string): boolean {
  const definition = functionRegistry.isBuiltIn(name) ? undefined : functionRegistry.get(name);
  return definition !== undefined && definition.chosenArgument === undefined;
}

/** Whether a written name may stand in a text that writes no reference: a logical word, or a built-in call that
 *  builds no reference from text, draws no chart and is no Database function. */
const namesNoReference = (written: WrittenName): boolean => {
  if (written.isReference || isBareName(written)) return false;
  const name = written.name.toUpperCase();
  return written.callOpen === -1 || (keptCall(name) && name !== BUILDS_REFERENCE && name !== DRAWS_A_CHART);
};

/** Each name `text` writes, but a workbook function's call, which answers a value whatever it is given. */
const builtInNames = (text: string): WrittenName[] =>
  writtenNames(text).filter((written) => written.callOpen === -1 || !isWorkbookCall(written.name.toUpperCase()));

// A bracket opened right after a name, digit or dot is a call's; any other `(` groups.
const CALL_BRACKET_BEFORE = /[\p{L}\p{N}_.]/u;

/** Whether `blanked` (literals blanked) writes a list in a grouping bracket, as a union is written: `(RAND(),RAND())`. */
function writesGroupedList(blanked: string): boolean {
  const open: string[] = [];
  return blanked.split("").some((char, index) => {
    if (char === "(") open.push(CALL_BRACKET_BEFORE.test(blanked[index - 1] ?? "") ? "call" : "group");
    else if (char === "{") open.push("constant");
    else if (char === ")" || char === "}") open.pop();
    return char === "," && open.at(-1) === "group";
  });
}

/** Whether `text` may answer anew (it calls a drawing built-in or a workbook function) and can answer only a value: it
 *  writes no range, sheet or grouped list (a union), and every other name in it is one `keepsReading` permits, or it
 *  writes no reference at all, so a choice or lookup in it picks only values. */
export function isDrawnValue(text: string): boolean {
  const blanked = blankedLiterals(text);
  if (evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name)) || REFERENCE_SIGN.test(blanked) || writesGroupedList(blanked)) return false;
  const names = builtInNames(text);
  return names.every(keepsReadingOf) || names.every(namesNoReference);
}

/** An element of an array constant reading as `cell`; a number is written as JavaScript prints it, which an array
 *  constant reads back exactly (a signed operand such as `(0-m)` it does not read). */
const elementOf = (cell: CellValue): string =>
  typeof cell === "number" ? String(cell) : typeof cell === "boolean" ? String(cell).toUpperCase() : renderOperand(cell);

/** What a drawn argument's value is handed on as: each error kept as its own error argument, ahead, as an array
 *  constant reads an error element as text; the other cells as one array constant, blanks left out as a reference's
 *  empty cells are. Errors are left out when `skipErrors`. Functions 1–13 read every cell of every argument alike,
 *  and the first error they meet is the table's first, so the table's shape is not kept. */
export function drawnValueHanded(value: FormulaValue, skipErrors: boolean): string[] {
  const cells = (isCellArray(value) ? cellsOf(value) : [value]).filter((cell) => !isBlankElement(cell));
  const errors = skipErrors ? [] : cells.filter(isSpreadsheetErrorValue).map((error) => error.code);
  const others = cells.filter((cell) => !isSpreadsheetErrorValue(cell));
  return others.length === 0 ? errors : [...errors, `{${others.map(elementOf).join(",")}}`];
}
