// Which arguments AGGREGATE's reference form (functions 1–13) takes as LET would bind them: calculated once, in written
// order, ahead of the call. Each may answer anew and can answer only a value.

import { blankedLiterals } from "./percentOperator";
import { DRAWS_A_CHART, keptCall } from "./computedRangeReads";
import { evaluatesAlike } from "./answersAlike";
import { functionRegistry } from "./registry";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { keepsReadingOf } from "./aggregateCalculated";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { closingBracket } from "./referenceCalls";

// A range, a spill reference or a sheet name in the text may make it answer a reference.
const REFERENCE_SIGN = /[:#!]/;
const ERROR_LITERAL = new RegExp(SPREADSHEET_ERRORS.map((code) => code.replace(/[/?!]/g, "\\$&")).join("|"), "gi");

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

/** Whether `text` is one call of a workbook function, whatever its arguments (a range, a cell on another sheet): it
 *  answers a value. One with a chart drawn inside keeps its place. */
function isWholeWorkbookCall(text: string): boolean {
  const names = writtenNames(text);
  const [outer] = names;
  if (outer === undefined || outer.callOpen === -1 || text.slice(0, outer.start).trim() !== "") return false;
  const closes = closingBracket(blankedLiterals(text), outer.callOpen);
  if (closes === -1 || text.slice(closes + 1).trim() !== "") return false;
  return isWorkbookCall(outer.name.toUpperCase()) && names.every((written) => written.name.toUpperCase() !== DRAWS_A_CHART);
}

/** Whether `blanked` (literals blanked) writes a list in a grouping bracket, as a union is written: `(RAND(),RAND())`.
 *  A bracket is a call's when a call opens there (`writtenNames`, which reads `IF (` as one). */
function writesGroupedList(text: string, blanked: string): boolean {
  const callOpens = new Set(writtenNames(text).map((written) => written.callOpen));
  const open: string[] = [];
  return blanked.split("").some((char, index) => {
    if (char === "(") open.push(callOpens.has(index) ? "call" : "group");
    else if (char === "{") open.push("constant");
    else if (char === ")" || char === "}") open.pop();
    return char === "," && open.at(-1) === "group";
  });
}

/** Whether `text` may answer anew (it calls a drawing built-in or a workbook function) and can answer only a value:
 *  one workbook function's call; or a text writing no range, spill, sheet or grouped list (a union) in which every
 *  other name is one `keepsReading` permits, or no reference is written at all, so a choice or lookup in it picks only
 *  values. Error literals are no reference sign. */
export function isDrawnValue(text: string): boolean {
  if (evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name))) return false;
  if (isWholeWorkbookCall(text)) return true;
  const blanked = blankedLiterals(text);
  if (REFERENCE_SIGN.test(blanked.replace(ERROR_LITERAL, "")) || writesGroupedList(text, blanked)) return false;
  const names = builtInNames(text);
  return names.every(keepsReadingOf) || names.every(namesNoReference);
}
