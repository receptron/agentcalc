/**
 * A range chain waiting on INDEX calls that pick from references written in them (`A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))`):
 * where each such call stands, so a reader can write each in its turn as the reference it picks and read that
 * reference, as Excel does, rather than the cells' values the chain's evaluation answers. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { wholeChainAwaitingCall, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { parseFunctionArgs } from "./expressionText";
import { unionPieces } from "./referenceAreas";
import { answersTable } from "./registry";
import { isSoleRangeReference } from "./spillCandidate";
import { referenceBounds } from "./referenceArithmetic";
import { closingBracket } from "./referenceCalls";

// INDEX(reference, row_num, [column_num], [area_num]): where area_num is, and how many arguments there are at least and at most.
export const INDEX_AREA_ARGUMENT = 3;
const INDEX_FEWEST_ARGUMENTS = 2;
export const INDEX_MOST_ARGUMENTS = 4;

/** Where a call stands in a text: its first character and the one after its `)`. */
export interface CallSpan {
  readonly start: number;
  readonly end: number;
}

/** Whether `text` is one range reference of more than one cell. */
function spansSeveralCells(text: string): boolean {
  const bounds = isSoleRangeReference(text) ? referenceBounds(text) : null;
  return bounds !== null && (bounds.endRow > bounds.startRow || bounds.endCol > bounds.startCol);
}

/** Whether INDEX's row or column is written with an array (`INDEX(A1:C3,{0},2)`) or a range of several cells
 *  (`INDEX(A1:A4,B1:B2)`): INDEX then answers element by element, values rather than a reference. */
export const liftsOverPositions = (args: readonly string[]): boolean =>
  args.slice(1, INDEX_AREA_ARGUMENT).some((arg) => answersTable(arg.trim()) || spansSeveralCells(arg.trim()));

const WHOLE_INDEX_CALL = /^INDEX\(/i;

/** Whether `text` is one INDEX call, written right after its name, picking from a reference or union written in it with
 *  positions that answer no table: it then names a reference or answers an error, whatever its positions evaluate to. */
export function picksWrittenReference(text: string): boolean {
  const open = text.indexOf("(");
  if (!WHOLE_INDEX_CALL.test(text) || closingBracket(blankedLiterals(text), open) !== text.length - 1) return false;
  const args = parseFunctionArgs(text.slice(open + 1, -1));
  const enough = args.length >= INDEX_FEWEST_ARGUMENTS && args.length <= INDEX_MOST_ARGUMENTS;
  return enough && unionPieces(args[0] ?? "") !== null && !liftsOverPositions(args);
}

/** Where each token starts in the text it was cut from. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((at, token) => {
    starts.push(at);
    return at + token.text.length;
  }, 0);
  return starts;
}

/** The span of `operand` in the text `tokens` were cut from. */
const operandSpan = (operand: RangeOperand, tokens: readonly FormulaToken[], starts: readonly number[]): CallSpan => {
  const start = starts[operand.first] ?? 0;
  return { start, end: (starts[operand.last] ?? 0) + (tokens[operand.last]?.text.length ?? 0) };
};

const NAMES_INDEX = /INDEX\(/i;

/** The spans of the INDEX calls among the operands of `text`, left to right, when the whole of it, without spaces at
 *  either end, is one range chain waiting on a call whose operands are each a reference or an INDEX call written alone
 *  that `picksWrittenReference` permits; null for any other text, which is read as before. */
export function indexRangeEnds(text: string): CallSpan[] | null {
  if (!text.includes(":") || !NAMES_INDEX.test(text) || text !== text.trim()) return null;
  const tokens = formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);
  const operands = wholeChainAwaitingCall(tokens);
  if (operands === null) return null;
  const starts = tokenStarts(tokens);
  const spans = operands.flatMap((operand) => (operand.kind === "reference" ? [] : [operandSpan(operand, tokens, starts)]));
  const calls = operands.filter((operand) => operand.kind !== "reference");
  const permitted = calls.every((operand, at) => operand.kind === "call" && !operand.bracketed && operand.sheet === null && picksAt(text, spans[at]));
  return permitted ? spans : null;
}

const picksAt = (text: string, span: CallSpan | undefined): boolean => span !== undefined && picksWrittenReference(text.slice(span.start, span.end));
