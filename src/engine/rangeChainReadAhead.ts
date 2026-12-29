/**
 * Which reference calls of a formula the read-ahead passes (referenceCalls.ts) leave for their reader, so that a drawing
 * range chain (rangeChainCallEnds.ts) takes its draws in written order. A formula is read this way only when such a
 * chain is written as a whole argument, and every drawing reference call in it ends such a chain or sits in one written
 * as a whole argument itself, read by its call in its turn; each outside the arguments read only when needed and the
 * places a call lifts over. Any other formula keeps the read-ahead as it was: a call read ahead beside one left for its
 * reader would draw out of order. Pure.
 */

import { codeUnits } from "./codeUnits";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { liftedOnce } from "./liftedOnce";
import { heldBackPositions } from "./pieceByPieceCalls";
import { draws, isDrawnRangeChain, referenceCallName } from "./rangeChainCallEnds";
import { rangeChains, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const READ_AHEAD_CALL = /(?<![\w.$])(?:INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/gi;
const CALL_NAME_END = /[\w.$]/;
const ARGUMENT_OPENERS: ReadonlySet<string> = new Set(["(", ","]);
const ARGUMENT_CLOSERS: ReadonlySet<string> = new Set([",", ")"]);
const NEVER = (): boolean => false;
const CALL_NAME_BEFORE = /[A-Za-z_][\w.]*\s*$/;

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

/** Whether `blanked`'s characters `first`..`end` (exclusive) are one whole argument of a call, read in its turn: in no
 *  argument read only when needed and in no place the call lifts over. */
function wholeArgumentTest(formula: string, blanked: string): (first: number, end: number) => boolean {
  const calls = innermostCalls(blanked);
  const held = heldBackPositions(blanked);
  return (first, end) => {
    const before = blanked.slice(0, first).trimEnd().at(-1) ?? "";
    const after = blanked.slice(end).trimStart()[0] ?? "";
    const open = calls[first] ?? -1;
    if (open === -1 || held[first] === true || !ARGUMENT_OPENERS.has(before) || !ARGUMENT_CLOSERS.has(after)) return false;
    return !liftsOver(formula, blanked, open, first, end);
  };
}

/** Whether the call whose `(` is at `open` lifts over (`liftedOnce`) a piece of the argument at `first`..`end`. */
function liftsOver(formula: string, blanked: string, open: number, first: number, end: number): boolean {
  const nameStart = blanked.slice(0, open).search(CALL_NAME_BEFORE);
  const call = formula.slice(nameStart, closeOf(blanked, open) + 1);
  const name = formula.slice(nameStart, open).trim();
  return liftedOnce(name, call).some((operand) => nameStart + operand.start >= first && nameStart + operand.end <= end);
}

/** Where each token of `tokens` starts in the text they spell. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((start, token) => (starts.push(start), start + token.text.length), 0);
  return starts;
}

/** Adds to `found` the start in the formula of each call ending a drawing chain of `text` (at `base` in the formula)
 *  that `admits` takes, and of those nested in such a chain's ends. */
function collectChainEnds(text: string, base: number, admits: (first: number, end: number) => boolean, found: Set<number>): void {
  const tokens = formulaTokens(text, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens);
  const endOf = (index: number): number => (starts[index] ?? 0) + (tokens[index]?.text.length ?? 0);
  const spelled = ({ first, last }: Pick<RangeOperand, "first" | "last">): string => text.slice(starts[first], endOf(last));
  rangeChains(tokens).forEach(({ operands }) => {
    const span = { first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0 };
    if (!isDrawnRangeChain(spelled(span)) || !admits(base + (starts[span.first] ?? 0), base + endOf(span.last))) return;
    operands.forEach((operand) => {
      const operandText = spelled(operand);
      const at = base + (starts[operand.first] ?? 0);
      const call = operandText.trimStart();
      if (referenceCallName(call.trimEnd()) !== null) found.add(at + operandText.length - call.length);
      const open = operandText.indexOf("(");
      if (open !== -1) collectChainEnds(operandText.slice(open + 1, operandText.lastIndexOf(")")), at + open + 1, admits, found);
    });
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

/** Whether the reference call starting at a position of `formula` is left for its reader rather than read ahead. */
export function readsInTurn(formula: string): (start: number) => boolean {
  if (!draws(formula)) return NEVER;
  const blanked = blankedLiterals(formula);
  const wholeArgument = wholeArgumentTest(formula, blanked);
  const ends = new Set<number>();
  collectChainEnds(formula, 0, wholeArgument, ends);
  if (ends.size === 0) return NEVER;
  const drawing = drawingReferenceCalls(formula, blanked);
  const units = drawing.map((start) => ({ start, close: closeOf(blanked, start) })).filter(({ start, close }) => wholeArgument(start, close + 1));
  const inTurn = (start: number): boolean => ends.has(start) || units.some((unit) => unit.start <= start && start <= unit.close);
  return drawing.every(inTurn) ? inTurn : NEVER;
}
