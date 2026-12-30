/**
 * Which call operands answer an array in Excel even with one cell, read from their text, so a call lifted over one
 * answers one cell as a call lifted over `{2}` does (`=SEQUENCE(SORT(2))` is 1). PERMITTED, all else a value as it
 * always was:
 * - a call oneCellTables.ts says answers an array (`answersArray`, a slice of an array constant or of a held table);
 * - a catcher whose first argument is, or calculates over, a one-cell array constant or a call this permits;
 * - any other call lifted (`liftedOperands`) over such a constant or call (`INDEX(A1:A3,{0}+0)`).
 * LET and a held value answer what was bound, which only their value tells (`passesShape`). Reading the registry for
 * what a call lifts over and the held values for which are tables is all it reads.
 */

import { arrayOperands, isWrittenArrayConstant, parseArrayConstant, type ArrayOperand } from "./arrayExpression";
import { holdsTable } from "./functions/let-lambda";
import { wholeCall } from "./heldDecisions";
import { keepsOneCellAnswer } from "./oneCellTables";
import { stripOuterParens } from "./outerParens";
import { CALL_NAMES, liftedOperands } from "./registry";

// A catcher answers its first argument, and a read keeping the shape keeps that argument's (a LET binding it shows so).
const SHAPE_KEEPING_CATCHERS = new Set(["IFERROR", "IFNA"]);

const SHAPE_PASSING_CALLS = new Set(["LET", "LET.VALUE"]);

/** Whether `text` is a call answering whatever its value is, array or not, so only reading it with its shape tells. */
export function passesShape(text: string): boolean {
  const call = wholeCall(text);
  return call !== null && SHAPE_PASSING_CALLS.has(call.name);
}

/** Whether `text` is a call that answers an array, one cell included (the module's PERMITTED list). */
export function answersOneCellArray(text: string): boolean {
  const call = wholeCall(text);
  if (call === null || SHAPE_PASSING_CALLS.has(call.name)) return false;
  if (keepsOneCellAnswer(call.name, call.args, holdsTable)) return true;
  if (SHAPE_KEEPING_CATCHERS.has(call.name)) return calculatesOverOneCellArray(stripOuterParens((call.args[0] ?? "").trim()));
  return liftedOperands(call.name, stripOuterParens(text.trim())).some(isOneCellArrayOperand);
}

/** Whether `text` is, or calculates over, a one-cell array constant or a call `answersOneCellArray` permits; a whole
 *  call is decided once, by `answersOneCellArray`. */
function calculatesOverOneCellArray(text: string): boolean {
  if (isOneCellArrayConstant(text)) return true;
  if (wholeCall(text) !== null) return answersOneCellArray(text);
  return arrayOperands(text, CALL_NAMES).some(isOneCellArrayOperand);
}

const isOneCellArrayOperand = ({ kind, text }: ArrayOperand): boolean =>
  (kind === "constant" && isOneCellArrayConstant(text)) || (kind === "call" && answersOneCellArray(text));

const isOneCellArrayConstant = (text: string): boolean => isWrittenArrayConstant(text) && parseArrayConstant(text)?.flat().length === 1;
