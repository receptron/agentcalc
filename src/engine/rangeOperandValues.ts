/**
 * Where a range operator in an expression being evaluated is decided by a value or an error: the first operand of its
 * chain that is no reference (rangeOperands.ts) is one, as in `A1:5`, `A1:(B2+1)`, `(5):A1` or a call's answer
 * written in (`A1:(5)`). Excel answers #VALUE! there, or that operand's error; joined as text instead, `1:5` read as
 * a time. A chain inside a call's arguments is the call's to read. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { decidingOperand, insideCalls, rangeChains, type OperandKind, type RangeChain } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

/** A range decided by an operand that is a value (`literal`, `calculation`) or an error, as offsets into the expression. */
export interface DecidedRange {
  readonly kind: "literal" | "error" | "calculation";
  /** Where the range's first operand starts: Excel has read every operand to its left. */
  readonly rangeStart: number;
  /** Where the deciding operand starts and ends (exclusive). */
  readonly operandStart: number;
  readonly operandEnd: number;
}

/** Whether the text beside `start` (before it) or `end` (after it), past spaces, is the range operator. */
export const besideRangeOperator = (text: string, start: number, end: number): boolean =>
  text.slice(0, start).trimEnd().endsWith(":") || text.slice(end).trimStart().startsWith(":");

/** Where each token starts in the text it was cut from. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((at, token) => {
    starts.push(at);
    return at + token.text.length;
  }, 0);
  return starts;
}

type DecidingKind = DecidedRange["kind"];

const decidesHere = (kind: OperandKind): kind is DecidingKind => kind === "literal" || kind === "error" || kind === "calculation";

interface CutText {
  readonly tokens: readonly FormulaToken[];
  readonly starts: readonly number[];
}

/** The range `chain` is, when an operand that is a value or an error decides it. */
function decidedChain({ tokens, starts }: CutText, chain: RangeChain): DecidedRange | undefined {
  const deciding = decidingOperand(chain);
  const [first] = chain.operands;
  if (first === undefined || deciding === undefined || !decidesHere(deciding.kind)) return undefined;
  const operandEnd = (starts[deciding.last] ?? 0) + (tokens[deciding.last]?.text.length ?? 0);
  return { kind: deciding.kind, rangeStart: starts[first.first] ?? 0, operandStart: starts[deciding.first] ?? 0, operandEnd };
}

/** The range chains of `expr` standing outside every call's arguments, and how its text is cut. */
function chainsOutsideCalls(expr: string): { cut: CutText; chains: RangeChain[] } {
  const tokens = expr.includes(":") ? formulaTokens(blankedLiterals(expr), SPREADSHEET_ERRORS) : [];
  const inCall = insideCalls(tokens);
  const chains = rangeChains(tokens).filter((chain) => inCall[chain.operands[0]?.first ?? 0] !== true);
  return { cut: { tokens, starts: tokenStarts(tokens) }, chains };
}

/** The first range of `expr`, outside every call's arguments, decided by a value or an error standing before
 *  `before`; undefined when there is none. */
export function decidedRange(expr: string, before = Number.POSITIVE_INFINITY): DecidedRange | undefined {
  const { cut, chains } = chainsOutsideCalls(expr);
  return chains.map((chain) => decidedChain(cut, chain)).find((decided) => decided !== undefined && decided.operandStart < before);
}

/** Whether a range of `expr`, outside every call's arguments, waits on a call to know its answer: its first operand
 *  that is no reference is a call, which only the call's answer, evaluated in turn, can settle. */
export const rangeAwaitsCall = (expr: string): boolean => chainsOutsideCalls(expr).chains.some((chain) => decidingOperand(chain)?.kind === "call");
