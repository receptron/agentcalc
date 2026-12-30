/**
 * A range chain ending at a reference call: the whole of an argument is one chain (`A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))`,
 * `S!A1:OFFSET(A1,IF(RAND()<0.5,0,2),0)`, `INDEX(…):INDEX(…)`), each operand a written reference or one call that
 * always names a reference or fails: INDEX naming one whatever its positions are (`picksWrittenReference`), OFFSET of
 * a written reference or INDIRECT, none of whose arguments answers a table. Read in its turn, it is the area its ends
 * bound, as the same chain with each call written as its reference is. Pure: nothing is evaluated here.
 */

import { answersAnew, calledNamesAt, callAnswersAnew } from "./answersAlike";
import { argumentStarts } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens } from "./formulaTokens";
import { referenceEnds } from "./heldReferenceText";
import { picksWrittenReference } from "./indexRangeEnds";
import { namesHandedAlone } from "./pieceByPieceCalls";
import { blankedLiterals } from "./percentOperator";
import { isRangeWithNonReference, wholeChainAwaitingCall, wholeReference } from "./rangeOperands";
import { answersTable } from "./registry";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const REFERENCE_CALL = /^(INDEX|OFFSET|INDIRECT)\s*\(/i;
const INDEX_NAME = "INDEX";
const OFFSET_NAME = "OFFSET";
const RANGE_OPERATOR = ":";
// A call written with spaces before its bracket (`OFFSET (A1,2,0)`) is the same call.
const SPACED_CALL = /(?<![\w.$])(INDEX|OFFSET|INDIRECT)\s+\(/gi;

/** One end of such a chain: its written text, and the call's name when it is a call. */
export interface ChainEnd {
  readonly text: string;
  readonly call: string | null;
}

/** Whether `text` is a reference as written: a cell or a range, perhaps bracketed or on a sheet. */
const isWrittenReference = (text: string): boolean => wholeReference(formulaTokens(text, SPREADSHEET_ERRORS)) !== null;

/** The name of the reference call `end` is whole, upper-cased, when it always names a reference or fails: an INDEX
 *  naming one (`picksWrittenReference`), an OFFSET of a written reference or an INDIRECT, none of whose arguments
 *  answers a table; null for anything else. */
export function referenceCallName(end: string): string | null {
  const name = REFERENCE_CALL.exec(end)?.[1]?.toUpperCase();
  if (name === undefined || argumentStarts(end) === null) return null;
  const args = parseFunctionArgs(end.slice(end.indexOf("(") + 1, -1)).map((arg) => arg.trim());
  const [base = "", ...positions] = args;
  if (name === INDEX_NAME) return picksWrittenReference(end) && !positions.some((position) => rangeChainCallEnds(position) !== null) ? name : null;
  if (name === OFFSET_NAME && !isWrittenReference(base)) return null;
  return args.some((arg) => answersTable(arg)) ? null : name;
}

/** Whether `text` draws when evaluated: it calls a function that answers anew, or hands one to a helper by name. */
export function draws(text: string): boolean {
  const blanked = blankedLiterals(text);
  return calledNamesAt(blanked).some(({ name, start }) => callAnswersAnew(blanked, name, start)) || namesHandedAlone(blanked).some(answersAnew);
}

/** The name of the call `call` when it is a reference call end (`referenceCallName`) that draws, read in its turn rather
 *  than ahead; null for any other text. */
export const drawnEndName = (call: string): string | null => (draws(call) ? referenceCallName(call) : null);

/** `written` with each reference call's name written up against its bracket, text in literals left as it is. */
function withCallsClosedUp(written: string): string {
  const spaced = Array.from(blankedLiterals(written).matchAll(SPACED_CALL));
  return spaced.reduceRight((text, { index, 0: call, 1: name = "" }) => `${text.slice(0, index)}${name}(${text.slice(index + call.length)}`, written);
}

/** The ends of `arg` when it is a range chain ending at a reference call, in written order; null for any other argument. */
export function rangeChainCallEnds(written: string): ChainEnd[] | null {
  if (!written.includes(RANGE_OPERATOR)) return null;
  const arg = withCallsClosedUp(written);
  const tokens = formulaTokens(arg, SPREADSHEET_ERRORS);
  if (!isRangeWithNonReference(tokens) || wholeChainAwaitingCall(tokens) === null) return null;
  const ends = referenceEnds(arg).map((text) => ({ text, call: referenceCallName(text) }));
  const admitted = ends.every(({ text, call }) => call !== null || isWrittenReference(text));
  return admitted && ends.some(({ call }) => call !== null) ? ends : null;
}

/** Whether `arg` is such a chain with an end that draws. */
export const isDrawnRangeChain = (arg: string): boolean => rangeChainCallEnds(arg)?.some(({ text }) => drawnEndName(text) !== null) === true;
