/**
 * A choosing call's answer that is a range chain passing references by its text alone (`IF(c,A1:IFERROR(A3,A3),1)`,
 * `CHOOSE(1,A1:LET(x,A3,x),1)`): once chosen, it is the range the chain bounds, as a range written there is (#992).
 * Permitted: the whole answer, outer brackets allowed, is one range chain of two operands, each a plain
 * reference or an unbracketed call written against its bracket that the injected test passes (passingCall.ts: IFERROR
 * or IFNA of a plain cell and a plain reference, or a LET plainLetReference.ts reads). Anything else is read as on
 * main. Pure, and light enough for the registry to read: nothing is evaluated here.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { stripOuterParens } from "./outerParens";
import { isPlainReference } from "./plainReference";
import { wholeChainAwaitingCall, type RangeOperand } from "./rangeOperands";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { parseFunctionArgs } from "./expressionText";

/** Whether a call written as a chain operand passes a reference by its text. */
export type PassesByText = (call: string) => boolean;

const CATCHER_CALL = /^(?:IFERROR|IFNA)\((.*)\)$/is;
const CATCHER_ARGUMENTS = 2;
const RANGE_OPERATOR = ":";
// A longer chain resolves to no one reference here, and read as a table loses its blank cells: it reads as on main.
const CHAIN_OPERANDS = 2;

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

/** Whether `answer` is such a chain of plain references and plain catchers naming no sheet, which the registry can tell
 *  without the workbook's sheets. */
const isLocalCatcherChain = (answer: string): boolean => passingOperands(answer, isPlainCatcher)?.every(({ namesSheet }) => !namesSheet) === true;

/** Whether `text` writes a call: a name followed by its bracket, outside texts. */
function writesCall(text: string): boolean {
  const tokens = tokensOf(text);
  return tokens.some(
    (token, at) =>
      token.kind === "word" &&
      isOther(
        tokens.slice(at + 1).find((next) => next.text.trim() !== ""),
        "(",
      ),
  );
}

/** Whether a choosing call's arguments `args`, `deciding` its deciding places, answer a chain of plain references and
 *  plain catchers naming no sheet in a place not deciding (`isLocalCatcherChain`), and write no other call anywhere, so
 *  nothing in the call draws or calculates beyond its plain reads. */
export function answersCatcherChain(args: readonly string[], deciding: readonly number[]): boolean {
  const chained = args.map((arg, place) => !deciding.includes(place) && isLocalCatcherChain(arg));
  return chained.includes(true) && args.every((arg, place) => chained[place] === true || !writesCall(arg));
}

/** The reference `answer` passes when it is such a chain and `resolve`, reading it as the evaluator reads it on its own
 *  (choiceRanges.ts), writes it as one plain reference; null for anything else, read as on main. */
export function passedRange(answer: string, passes: PassesByText, resolve: (text: string) => string): string | null {
  if (!isPassingRangeChain(answer, passes)) return null;
  const resolved = resolve(stripOuterParens(answer.trim()).trim()).trim();
  return isSoleReference(resolved) ? resolved : null;
}
