/**
 * Which reference calls of a formula the read-ahead passes (referenceCalls.ts) leave for their reader, so that a drawing
 * range chain (rangeChainCallEnds.ts) takes its draws in written order. Only one shape is read this way, and every other
 * formula keeps the read-ahead as it was: drawing chains written as whole arguments of one call, outside the arguments
 * that call reads only when needed and the places it lifts over; a draw written before them only outside that call,
 * written at the top of the formula, or in an earlier argument of an aggregate reading its arguments in written order;
 * a draw written after them, inside a bracket holding them, only in such an aggregate or a catcher's fallback;
 * no drawing choice outside them that may answer anything but a constant, which the evaluator may decide ahead
 * (heldDecisions.ts); and every drawing reference call of the formula an end of one of them. The rule deliberately
 * refuses shapes that would read alike, so a shape nobody listed keeps the reading it had. Pure, but for the cell
 * formula a nested reading looks back at (ownFormulaRead.ts).
 */

import { codeUnits } from "./codeUnits";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import type { EvaluatorContext } from "./evaluatorContext";
import { ANSWERS_AT, isWrittenReference, isWrittenScalar, wholeCall } from "./heldDecisions";
import { liftedOnce } from "./liftedOnce";
import { ownFormulaRead } from "./ownFormulaRead";
import { heldBackPositions } from "./pieceByPieceCalls";
import { draws, isDrawnRangeChain, referenceCallName } from "./rangeChainCallEnds";
import { rangeChains, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const READ_AHEAD_CALL = /(?<![\w.$])(?:INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/gi;
const CALL_NAME_END = /[\w.$]/;
const ARGUMENT_OPENERS: ReadonlySet<string> = new Set(["(", ","]);
const ARGUMENT_CLOSERS: ReadonlySet<string> = new Set([",", ")"]);
const NEVER = (): boolean => false;
const DECIDING_CALL = /(?<![\w.$])(?:IF|IFS|CHOOSE|SWITCH)\s*\(/gi;

/** A drawing chain written as a whole argument: its span in the formula, and each operand's text and start. */
interface DrawnChain {
  readonly first: number;
  readonly end: number;
  readonly operands: readonly { readonly text: string; readonly at: number }[];
}
const CALL_NAME_BEFORE = /[A-Za-z_][\w.]*\s*$/;
// Aggregates reading each argument in written order, a range chain through the reader (`chosenOf`).
const IN_ORDER_READERS: ReadonlySet<string> = new Set(["SUM", "COUNT", "COUNTA", "PRODUCT", "MAX", "MIN", "AVERAGE"]);
// Catchers reading their fallback only after their first argument.
const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);

/** For each position of literal-blanked text, the index of the `(` opening the innermost call holding it, or -1 when
 *  the innermost bracket holding it is no call's. */
function innermostCalls(blanked: string): number[] {
  const open: number[] = [];
  const last = { written: "" };
  return codeUnits(blanked).map((char, at) => {
    const innermost = open.at(-1) ?? -1;
    if (char === "(") open.push(CALL_NAME_END.test(last.written) ? at : -1);
    else if (char === "{") open.push(-1);
    else if (char === ")" || char === "}") open.pop();
    if (char.trim() !== "") last.written = char;
    return innermost;
  });
}

/** The call whose `(` is at `open` in `formula` (literal-blanked `blanked`): where its name starts, its name, and its text. */
function callOpenedAt(formula: string, blanked: string, open: number): { nameStart: number; name: string; text: string } {
  const nameStart = blanked.slice(0, open).search(CALL_NAME_BEFORE);
  return { nameStart, name: formula.slice(nameStart, open).trim(), text: formula.slice(nameStart, closeOf(blanked, open) + 1) };
}

/** The `(` of the call `blanked`'s characters `first`..`end` (exclusive) are one whole argument of, read in its turn:
 *  in no argument that call reads only when needed and in no place it lifts over; -1 for any other span. */
function argumentCallTest(formula: string, blanked: string): (first: number, end: number) => number {
  const calls = innermostCalls(blanked);
  return (first, end) => {
    const before = blanked.slice(0, first).trimEnd().at(-1) ?? "";
    const after = blanked.slice(end).trimStart()[0] ?? "";
    const open = calls[first] ?? -1;
    if (open === -1 || !ARGUMENT_OPENERS.has(before) || !ARGUMENT_CLOSERS.has(after)) return -1;
    const call = callOpenedAt(formula, blanked, open);
    // The call's own text alone says whether it holds the argument back; a call it sits in may hold the whole call.
    if (heldBackPositions(blankedLiterals(call.text))[first - call.nameStart] === true) return -1;
    return liftedOnce(call.name, call.text).some((operand) => call.nameStart + operand.start >= first && call.nameStart + operand.end <= end) ? -1 : open;
  };
}

/** Where each token of `tokens` starts in the text they spell. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((start, token) => (starts.push(start), start + token.text.length), 0);
  return starts;
}

/** Each drawing chain of `text` (at `base` in the formula) that `admits` takes, as its span in the formula and its
 *  operands' texts and starts; chains nested in a chain's operands are not among them, so their reference calls end none. */
function drawnChains(text: string, base: number, admits: (first: number, end: number) => boolean): DrawnChain[] {
  const tokens = formulaTokens(text, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens);
  const endOf = (index: number): number => (starts[index] ?? 0) + (tokens[index]?.text.length ?? 0);
  const spelled = ({ first, last }: Pick<RangeOperand, "first" | "last">): string => text.slice(starts[first], endOf(last));
  return rangeChains(tokens).flatMap(({ operands }) => {
    const span = { first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0 };
    const [first, end] = [base + (starts[span.first] ?? 0), base + endOf(span.last)];
    if (!isDrawnRangeChain(spelled(span)) || !admits(first, end)) return [];
    return [{ first, end, operands: operands.map((operand) => ({ text: spelled(operand), at: base + (starts[operand.first] ?? 0) })) }];
  });
}

/** Adds to `found` the start in the formula of each call ending `chain`. */
function collectChainEnds(chain: DrawnChain, found: Set<number>): void {
  chain.operands.forEach(({ text, at }) => {
    const call = text.trimStart();
    if (referenceCallName(call.trimEnd()) !== null) found.add(at + text.length - call.length);
  });
}

/** Whether a choosing call written in `formula` outside `chains` draws and may answer something other than a constant
 *  written: the evaluator may then decide it ahead of the chains (heldDecisions.ts). */
function decidesAhead(formula: string, blanked: string, chains: readonly DrawnChain[]): boolean {
  const outside = withChainsBlank(formula, chains);
  return Array.from(withChainsBlank(blanked, chains).matchAll(DECIDING_CALL)).some(({ index }) => {
    const text = outside.slice(index, closeOf(blanked, index) + 1);
    if (!draws(text)) return false;
    const call = wholeCall(text);
    const answersAt = call === null ? undefined : ANSWERS_AT[call.name];
    if (call === null || answersAt === undefined) return true;
    return call.args.slice(1).some((arg, at) => answersAt(at + 1, call.args.length) && (!isWrittenScalar(arg) || isWrittenReference(arg)));
  });
}

/** The start of each reference call the read-ahead passes read in literal-blanked `blanked` whose text in `formula` draws. */
function drawingReferenceCalls(formula: string, blanked: string): number[] {
  return Array.from(blanked.matchAll(READ_AHEAD_CALL))
    .map((match) => match.index)
    .filter((start) => draws(formula.slice(start, closeOf(blanked, start) + 1)));
}

/** Index of the `)` closing the first bracket at or after `start` of literal-blanked text, or the text's last index. */
function closeOf(blanked: string, start: number): number {
  const depth = { value: 0 };
  const close = codeUnits(blanked.slice(start)).findIndex((char) => {
    if (char === "(") depth.value += 1;
    else if (char === ")") depth.value -= 1;
    return char === ")" && depth.value === 0;
  });
  return close === -1 ? blanked.length - 1 : start + close;
}

/** `text` with each of `chains` written as spaces. */
const withChainsBlank = (text: string, chains: readonly DrawnChain[]): string =>
  chains.reduce((blank, { first, end }) => blank.slice(0, first) + " ".repeat(Math.max(0, Math.min(end, blank.length) - first)) + blank.slice(end), text);

/** Whether the chains `chains` of `formula`, arguments of the call whose `(` is at `open`, are read before any draw
 *  written before the last of them: that call reads them first, so a draw may precede them only outside it with the
 *  call written at the top of the formula, or in an earlier argument of a call reading its arguments in written order. */
function readsBeforeEarlierDraws(formula: string, blanked: string, chains: readonly DrawnChain[], open: number): boolean {
  const last = chains.at(-1)?.end ?? 0;
  const { nameStart, name } = callOpenedAt(formula, blanked, open);
  const outside = draws(formula.slice(0, nameStart));
  const inside = draws(withChainsBlank(formula.slice(0, last), chains).slice(open + 1));
  const atTop = codeUnits(blanked.slice(0, nameStart)).reduce((depth, char) => depth + (char === "(" ? 1 : char === ")" ? -1 : 0), 0) === 0;
  return (!outside || atTop) && (!inside || IN_ORDER_READERS.has(name.toUpperCase()));
}

/** The `(` of each bracket of literal-blanked `blanked` open at `at`, outermost first, and whether a call's name opens it. */
function enclosingBrackets(blanked: string, at: number): { open: number; isCall: boolean }[] {
  return codeUnits(blanked.slice(0, at)).reduce<{ open: number; isCall: boolean }[]>((open, char, index) => {
    if (char === "(") return [...open, { open: index, isCall: CALL_NAME_END.test(blanked.slice(0, index).trimEnd().at(-1) ?? "") }];
    return char === ")" ? open.slice(0, -1) : open;
  }, []);
}

/** Whether every draw written after the chains `chains` of `formula`, inside a bracket holding them, is read after them:
 *  only in a call reading its arguments in written order, or in the fallback of a catcher whose first argument holds
 *  them. A lift, a reader taking a later argument first, or a bracketed calculation may read a later draw first. */
function readsBeforeLaterDraws(formula: string, blanked: string, chains: readonly DrawnChain[]): boolean {
  const last = chains.at(-1)?.end ?? 0;
  const outside = withChainsBlank(formula, chains);
  return enclosingBrackets(blanked, chains[0]?.first ?? 0).every(({ open, isCall }) => {
    const close = closeOf(blanked, open);
    if (!draws(outside.slice(last, close))) return true;
    const name = isCall ? callOpenedAt(formula, blanked, open).name.toUpperCase() : "";
    if (IN_ORDER_READERS.has(name)) return true;
    const firstArgumentEnd = open + 1 + (parseFunctionArgs(formula.slice(open + 1, close))[0] ?? "").length;
    return CATCHERS.has(name) && last <= firstArgumentEnd;
  });
}

/** Whether the chains `chains` of `formula` are arguments of one call, read before every draw written before or after them
 *  in that call or a call holding it. */
function readsFirstInOneCall(formula: string, blanked: string, chains: readonly DrawnChain[], callOf: (chain: DrawnChain) => number): boolean {
  const last = chains.at(-1);
  if (last === undefined || chains.some((chain) => callOf(chain) !== callOf(last))) return false;
  return readsBeforeEarlierDraws(formula, blanked, chains, callOf(last)) && readsBeforeLaterDraws(formula, blanked, chains);
}

/** Whether the reference call starting at a position of `formula` is left for its reader rather than read ahead. */
export function readsInTurn(formula: string): (start: number) => boolean {
  if (!draws(formula)) return NEVER;
  const blanked = blankedLiterals(formula);
  const argumentCall = argumentCallTest(formula, blanked);
  const admits = (first: number, end: number): boolean => argumentCall(first, end) !== -1;
  const chains = drawnChains(formula, 0, admits);
  if (!readsFirstInOneCall(formula, blanked, chains, ({ first, end }) => argumentCall(first, end))) return NEVER;
  if (decidesAhead(formula, blanked, chains)) return NEVER;
  const ends = new Set<number>();
  chains.forEach((chain) => collectChainEnds(chain, ends));
  return drawingReferenceCalls(formula, blanked).every((start) => ends.has(start)) ? (start) => ends.has(start) : NEVER;
}

const lastAdmission = { formula: "", admits: false };

/** Whether `context`'s cell formula, as handed to the evaluator or as a nested reading looks back at it, is read in turn
 *  at all (`readsInTurn`): every reading of a range chain in its turn is for such a formula only, so a formula the rule
 *  refuses reads as it did. */
export function readsCellInTurn(context: EvaluatorContext): boolean {
  const formula = context.rootFormula ?? ownFormulaRead(context);
  if (formula === null) return false;
  if (lastAdmission.formula !== formula) Object.assign(lastAdmission, { formula, admits: readsInTurn(formula) !== NEVER });
  return lastAdmission.admits;
}
