/**
 * A range chain ending at a reference call: the whole of an argument is one chain (`A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))`,
 * `S!A1:OFFSET(A1,IF(RAND()<0.5,0,2),0)`, `INDEX(…):INDEX(…)`), each operand a written reference or one call that
 * always names a reference or fails: INDEX naming one whatever its positions are (`picksWrittenReference`), OFFSET of
 * a written reference or INDIRECT, none of whose arguments answers a table. Read in its turn, it is the area its ends
 * bound, as the same chain with each call written as its reference is. Pure: nothing is evaluated here.
 */

import { calledNamesAt, callAnswersAnew } from "./answersAlike";
import { argumentStarts } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { referenceEnds } from "./heldReferenceText";
import { picksWrittenReference } from "./indexRangeEnds";
import { heldBackPositions } from "./pieceByPieceCalls";
import { blankedLiterals } from "./percentOperator";
import { isRangeWithNonReference, rangeChains, wholeChainAwaitingCall, wholeReference, type RangeOperand } from "./rangeOperands";
import { answersTable } from "./registry";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const REFERENCE_CALL = /^(INDEX|OFFSET|INDIRECT)\s*\(/i;
const INDEX_NAME = "INDEX";
const OFFSET_NAME = "OFFSET";
const RANGE_OPERATOR = ":";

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
function referenceCallName(end: string): string | null {
  const name = REFERENCE_CALL.exec(end)?.[1]?.toUpperCase();
  if (name === undefined || argumentStarts(end) === null) return null;
  if (name === INDEX_NAME) return picksWrittenReference(end) ? name : null;
  const args = parseFunctionArgs(end.slice(end.indexOf("(") + 1, -1)).map((arg) => arg.trim());
  const [base = ""] = args;
  if (name === OFFSET_NAME && !isWrittenReference(base)) return null;
  return args.some((arg) => answersTable(arg)) ? null : name;
}

/** Whether `text` draws when evaluated. */
function draws(text: string): boolean {
  const blanked = blankedLiterals(text);
  return calledNamesAt(blanked).some(({ name, start }) => callAnswersAnew(blanked, name, start));
}

/** The name of the call `call` when it is a reference call end (`referenceCallName`) that draws, read in its turn rather
 *  than ahead; null for any other text. */
export const drawnEndName = (call: string): string | null => (draws(call) ? referenceCallName(call) : null);

/** The ends of `arg` when it is a range chain ending at a reference call, in written order; null for any other argument. */
export function rangeChainCallEnds(arg: string): ChainEnd[] | null {
  if (!arg.includes(RANGE_OPERATOR)) return null;
  const tokens = formulaTokens(arg, SPREADSHEET_ERRORS);
  if (!isRangeWithNonReference(tokens) || wholeChainAwaitingCall(tokens) === null) return null;
  const ends = referenceEnds(arg).map((text) => ({ text, call: referenceCallName(text) }));
  const admitted = ends.every(({ text, call }) => call !== null || isWrittenReference(text));
  return admitted && ends.some(({ call }) => call !== null) ? ends : null;
}

/** Whether `arg` is such a chain with an end that draws. */
export const isDrawnRangeChain = (arg: string): boolean => rangeChainCallEnds(arg)?.some(({ text }) => drawnEndName(text) !== null) === true;

/** Where each token of `tokens` starts in the text they spell. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((start, token) => (starts.push(start), start + token.text.length), 0);
  return starts;
}

/** Which reference calls of `formula` are read in their turn (`withRangeChainsRead`) rather than ahead: each call
 *  ending a chain with a drawing end, nested chains included, and beside such a chain every other drawing reference
 *  call (`drawnEndName`), whose draw read ahead would come before the chain's. An argument read only when needed is
 *  read as the evaluator reads it there. The answer takes a call's start in `formula` and its text. */
export function readsInTurn(formula: string): (start: number, call: string) => boolean {
  const chainEnds = new Set<number>();
  if (draws(formula)) collectDrawnEnds(formula, 0, chainEnds);
  if (chainEnds.size === 0) return () => false;
  const held = heldBackPositions(blankedLiterals(formula));
  return (start, call) => held[start] !== true && (chainEnds.has(start) || drawnEndName(call) !== null);
}

function collectDrawnEnds(text: string, base: number, found: Set<number>): void {
  const tokens = formulaTokens(text, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens);
  const spelled = ({ first, last }: RangeOperand): string => text.slice(starts[first], (starts[last] ?? 0) + (tokens[last]?.text.length ?? 0));
  rangeChains(tokens).forEach(({ operands }) => {
    const [first, last] = [operands[0], operands.at(-1)];
    const whole = first === undefined || last === undefined ? "" : spelled({ ...first, last: last.last });
    if (!isDrawnRangeChain(whole)) return;
    operands.forEach((operand) => {
      const operandText = spelled(operand);
      const at = base + (starts[operand.first] ?? 0);
      const call = operandText.trimStart();
      if (referenceCallName(call.trimEnd()) !== null) found.add(at + operandText.length - call.length);
      const open = operandText.indexOf("(");
      if (open !== -1) collectDrawnEnds(operandText.slice(open + 1, operandText.lastIndexOf(")")), at + open + 1, found);
    });
  });
}
