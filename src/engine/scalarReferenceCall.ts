/** Whether a reference call that failed answers that same error when calculated as a value. Pure. */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const REFERENCE_CALL = /^(INDEX|OFFSET|INDIRECT)\s*\(/i;
// A name written without a call: a cell, a defined name, a LET's or LAMBDA's name, TRUE or FALSE.
const WRITTEN_NAME = /(?<![\w.$])\$?[A-Za-z_\\][\w.$]*(?![\w.$])(?!\s*\()/g;
// A text literal once blanked (`"__"`), whose filler is no name.
const BLANKED_TEXT = /"_*"/g;
const ONE_CELL = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
// A sheet, a range, a spill or a union of pieces: anything that may name more than one cell.
const MAY_NAME_MANY = /[!:#]|^\s*\(.*,.*\)\s*$/;

/** Whether `arg` is surely one value: every name in it is one cell or a logical value, it names no range, sheet,
 *  spill or union, and `answersTable` says it answers no table. */
export function isSurelyOneValue(arg: string, answersTable: (text: string) => boolean): boolean {
  const blanked = blankedLiterals(arg);
  if (MAY_NAME_MANY.test(blanked) || answersTable(arg.trim())) return false;
  return (blanked.replace(BLANKED_TEXT, '""').match(WRITTEN_NAME) ?? []).every((name) => ONE_CELL.test(name) || LOGICAL.test(name));
}

/** Whether `written`, a reference call that named an error, answers that error calculated as a value: one INDEX,
 *  OFFSET or INDIRECT call whose arguments past the reference (INDIRECT's all) are each surely one value, so the
 *  call lifts over none of them. Anything else, a LET or a choice included, is read again. */
export function failsAlikeAsValue(written: string, answersTable: (text: string) => boolean): boolean {
  const text = written.trim();
  const [opening, name] = REFERENCE_CALL.exec(text) ?? [];
  if (opening === undefined || name === undefined || closingBracket(blankedLiterals(text), opening.length - 1) !== text.length - 1) return false;
  const args = parseFunctionArgs(text.slice(opening.length, -1));
  const valueArgs = name.toUpperCase() === "INDIRECT" ? args : args.slice(1);
  return valueArgs.every((arg) => arg.trim() === "" || isSurelyOneValue(arg, answersTable));
}
