/**
 * IF, IFS, IFERROR, IFNA, CHOOSE and SWITCH answer the reference they choose, as in Excel, so an empty
 * cell chosen reads as empty where emptiness is read (`IF(TRUE,D1)&"!"` is "!"), not as its value 0.
 * Pure: evaluation and emptiness are injected.
 */

import { stripOuterParens } from "./condition";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { chosenAnswer, type Evaluate } from "./unionCalls";
import { isCellArray } from "./cellArray";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";

const CHOOSING_CALL = /^(IF|IFS|IFERROR|IFNA|CHOOSE|SWITCH)\s*\(/i;
const FALLBACK_ARGUMENTS = 2;

interface CallParts {
  name: string;
  args: string[];
}

/** The choosing call `text` is, whole: its name and its arguments; or null. */
function choosingCall(text: string): CallParts | null {
  const call = stripOuterParens(text.trim());
  const match = CHOOSING_CALL.exec(call);
  const open = match ? match[0].length - 1 : -1;
  if (!match || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** The one cell `text` references, perhaps in brackets, or null for anything else. */
export function soleCell(text: string): string | null {
  const inner = stripOuterParens(text.trim()).trim();
  return isSoleReference(inner) && !isSoleRangeReference(inner) ? inner : null;
}

/** Whether an argument of the call, or of a choosing call inside it, is an empty cell's reference: only
 *  then can the call answer one, so no other call is evaluated here. */
function mayAnswerBlank(call: CallParts, isCellEmpty: (ref: string) => boolean): boolean {
  return call.args.some((arg) => {
    const cell = soleCell(arg);
    if (cell !== null) return isCellEmpty(cell);
    const inner = choosingCall(arg);
    return inner !== null && mayAnswerBlank(inner, isCellEmpty);
  });
}

/** IFERROR's or IFNA's argument as written: the first, unless its value is the error caught. */
function fallbackAnswer({ name, args }: CallParts, evaluate: Evaluate): string | null {
  if (args.length !== FALLBACK_ARGUMENTS) return null;
  const value = evaluate(args[0] ?? "");
  if (isCellArray(value)) return null;
  const caught = isSpreadsheetErrorValue(value) && (name === "IFERROR" || value.code === "#N/A");
  return (caught ? args[1] : args[0]) ?? null;
}

/** The argument the call answers with, as written, or null when nothing decides. */
function answeredText(call: CallParts, text: string, evaluate: Evaluate): string | null {
  const answer = call.name === "IFERROR" || call.name === "IFNA" ? fallbackAnswer(call, evaluate) : chosenAnswer(text, evaluate);
  return answer === null || answer.trim() === "" ? null : answer;
}

/** The empty cell `text` answers, through choosing calls, as its reference; null for anything else. */
function answeredBlank(text: string, evaluate: Evaluate, isCellEmpty: (ref: string) => boolean): string | null {
  const cell = soleCell(text);
  if (cell !== null) return isCellEmpty(cell) ? cell : null;
  const call = choosingCall(text);
  const answer = call === null ? null : answeredText(call, text, evaluate);
  return answer === null ? null : answeredBlank(answer, evaluate, isCellEmpty);
}

/** The empty cell the choosing call `text` answers, as its reference (`IF(TRUE,D1)` → `D1` when D1 is
 *  empty), or null: for any other call, for a filled cell chosen, or when nothing decides. */
export function blankChosen(text: string, evaluate: Evaluate, isCellEmpty: (ref: string) => boolean): string | null {
  const call = choosingCall(text);
  if (call === null || !mayAnswerBlank(call, isCellEmpty)) return null;
  return answeredBlank(text, evaluate, isCellEmpty);
}
