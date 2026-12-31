/**
 * A choosing call's answer that is a range chain passing references by its text alone (`IF(c,A1:IFERROR(A3,A3),1)`,
 * `CHOOSE(1,A1:LET(x,A3,x),1)`): once chosen, it is the range the chain bounds, as a range written there is (#992).
 * Permitted: the whole answer, outer brackets allowed, is one range chain of two operands, each a plain
 * reference or an unbracketed call written against its bracket that the injected test passes (passingCall.ts: IFERROR
 * or IFNA of a plain cell and a plain reference, a LET plainLetReference.ts reads, a pick deciding by written cells
 * alone, or a plain INDEX, OFFSET or INDIRECT). Anything else is read as on main. Pure: nothing is evaluated here.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { stripOuterParens } from "./outerParens";
import { isPlainReference } from "./plainLetReference";
import { wholeChainAwaitingCall, type RangeOperand } from "./rangeOperands";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { parseFunctionArgs } from "./expressionText";
import { rangeOperatorsBesideCallsAt } from "./chosenRangeChainReaders";
import { blankedLiterals } from "./percentOperator";
import { deepestBracket } from "./aggregateDrawnValues";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";

/** Whether a call written as a chain operand passes a reference by its text. */
export type PassesByText = (call: string) => boolean;

const CATCHER_CALL = /^(?:IFERROR|IFNA)\((.*)\)$/is;
const CATCHER_ARGUMENTS = 2;
const RANGE_OPERATOR = ":";
// A longer chain resolves to no one reference here, and read as a table loses its blank cells: it reads as on main.
const CHAIN_OPERANDS = 2;
const FORMULA_MARK = /^\s*=/;
const RANGE_OPERATORS = /:/g;
const REFERENCE_CHARACTER = /[A-Za-z0-9$]/;
const NAME_BEFORE = /[\w.]\s*$/;
const OPENERS = "({";
const CLOSERS = ")}";

const tokensOf = (text: string): FormulaToken[] => formulaTokens(text, SPREADSHEET_ERRORS);

/** `operand`'s text as written among `tokens`. */
const operandText = (tokens: readonly FormulaToken[], operand: RangeOperand): string =>
  tokens
    .slice(operand.first, operand.last + 1)
    .map((token) => token.text)
    .join("")
    .trim();

/** Whether `call` is IFERROR or IFNA of a plain cell and a plain reference. */
export function isPlainCatcher(call: string): boolean {
  const inner = CATCHER_CALL.exec(call)?.[1];
  if (inner === undefined) return false;
  const args = parseFunctionArgs(inner).map((arg) => arg.trim());
  const [first = "", second = ""] = args;
  return args.length === CATCHER_ARGUMENTS && isPlainReference(first) && !isSoleRangeReference(first) && isPlainReference(second);
}

/** Whether the chain operand `operand`, written `text`, is a plain reference or an unbracketed call `passes` passes. */
function isPassingOperand(text: string, operand: RangeOperand, passes: PassesByText): boolean {
  if (operand.kind === "reference") return isPlainReference(text);
  return operand.kind === "call" && !operand.bracketed && passes(text);
}

/** The two operands of `answer` when it is such a range chain, a passing call among them; null for anything else. */
function passingOperands(answer: string, passes: PassesByText): readonly RangeOperand[] | null {
  const text = stripOuterParens(answer.trim()).trim();
  if (!text.includes(RANGE_OPERATOR)) return null;
  const tokens = tokensOf(text);
  const operands = wholeChainAwaitingCall(tokens);
  if (operands?.length !== CHAIN_OPERANDS) return null;
  return operands.every((operand) => isPassingOperand(operandText(tokens, operand), operand, passes)) ? operands : null;
}

/** Whether `answer` is such a range chain, with a passing call among its operands. */
export const isPassingRangeChain = (answer: string, passes: PassesByText): boolean => passingOperands(answer, passes) !== null;

/** The reference `answer` passes when it is such a chain and `resolve`, reading it as the evaluator reads it on its own
 *  (choiceRanges.ts), writes it as one plain reference; null for anything else, read as on main. */
export function passedRange(answer: string, passes: PassesByText, resolve: (text: string) => string): string | null {
  if (!isPassingRangeChain(answer, passes)) return null;
  const resolved = resolve(stripOuterParens(answer.trim()).trim()).trim();
  return isSoleReference(resolved) ? resolved : null;
}

/** Whether `answer`, as the evaluator hands it on, is the whole argument `cellFormula` (the cell's own formula as
 *  written) writes around its one range operator that is not plain (`unplainRangeOperators`), outer brackets aside and
 *  case aside (the evaluator writes a logical in lower case; a permitted end holds no other text but a quoted cell): an
 *  operand the evaluator rewrote (`+A3`, a LET name inlined), a sign or space before it, or a formula with no or several
 *  such operators is not. */
export function writesChainAsRead(answer: string, cellFormula: string): boolean {
  // The argument walk recurses once per grouping bracket, so a deeper formula is refused before it could exhaust the stack.
  if (deepestBracket(blankedLiterals(cellFormula)) > MAX_BRACKET_DEPTH) return false;
  const [at, ...others] = unplainRangeOperators(cellFormula);
  if (at === undefined || others.length > 0) return false;
  const written = argumentAround(cellFormula, blankedLiterals(cellFormula), at).replace(FORMULA_MARK, "");
  return wholeChain(written).toUpperCase() === wholeChain(answer).toUpperCase();
}

/** Where `text` writes a range operator outside its literals that is not plain: only one touching a letter, digit or
 *  `$` on both sides, with no call after it (`A1:A3`, `S!A1:B2`), is plain; one beside a call, a bracket, a sign, a
 *  space or anything else may be read otherwise than written. */
function unplainRangeOperators(text: string): number[] {
  const blanked = blankedLiterals(text);
  const besideCalls = new Set(rangeOperatorsBesideCallsAt(text));
  return Array.from(blanked.matchAll(RANGE_OPERATORS), ({ index }) => index).filter(
    (index) => besideCalls.has(index) || !REFERENCE_CHARACTER.test(blanked[index - 1] ?? "") || !REFERENCE_CHARACTER.test(blanked[index + 1] ?? ""),
  );
}

const wholeChain = (text: string): string => stripOuterParens(text.trim()).trim();

/** The text of the argument of `written` (`blanked` its literal-blanked text) holding the position `at`, from the
 *  comma or call bracket before it to the comma or bracket after it; a bracket that only groups is part of it. */
function argumentAround(written: string, blanked: string, at: number): string {
  const start = edgeBefore(blanked, at);
  const opensGroup = blanked[start] === "(" && !NAME_BEFORE.test(blanked.slice(0, start));
  if (opensGroup) return argumentAround(written, blanked, start);
  return written.slice(start + 1, edgeAfter(blanked, at));
}

/** Where the unmatched `(`, `{` or `,` before `at` stands; -1 at the formula's start. */
function edgeBefore(blanked: string, at: number): number {
  const depth = { value: 0 };
  const positions = Array.from({ length: at }, (_, offset) => at - 1 - offset);
  return positions.find((position) => isEdge(blanked[position] ?? "", depth, CLOSERS, OPENERS)) ?? -1;
}

/** Where the unmatched `)`, `}` or `,` from `at` on stands; the formula's length at its end. */
function edgeAfter(blanked: string, at: number): number {
  const depth = { value: 0 };
  const positions = Array.from({ length: blanked.length - at }, (_, offset) => at + offset);
  return positions.find((position) => isEdge(blanked[position] ?? "", depth, OPENERS, CLOSERS)) ?? blanked.length;
}

/** Whether `char`, met walking away from a position, ends the argument holding it: a comma or a bracket `leaving`
 *  closes at depth 0; a bracket `entering` deepens the walk. */
function isEdge(char: string, depth: { value: number }, entering: string, leaving: string): boolean {
  if (entering.includes(char)) depth.value += 1;
  else if (leaving.includes(char)) depth.value -= 1;
  return depth.value < 0 || (char === "," && depth.value === 0);
}
