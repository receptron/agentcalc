/**
 * Which reference calls of a formula the read-ahead passes (referenceCalls.ts) leave for their reader, so that a drawing
 * range chain (rangeChainCallEnds.ts) takes its draws in written order. Only one shape is read this way, and every other
 * formula keeps the read-ahead as it was: drawing chains written as whole arguments of one aggregate that reads its
 * arguments once each, in written order, written at the top of the formula; no draw, reference call, union or range
 * ending at a call anywhere else in the formula; and each end's positions written only of numbers, text, logicals,
 * operators and a few calls that read nothing but their own arguments. The rule deliberately refuses shapes that would read alike, so a shape nobody listed keeps the reading
 * it had. Pure, but for the cell formula a nested reading looks back at (ownFormulaRead.ts).
 */

import { codeUnits } from "./codeUnits";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import type { EvaluatorContext } from "./evaluatorContext";
import { ownFormulaRead } from "./ownFormulaRead";
import { draws, isDrawnRangeChain, referenceCallName } from "./rangeChainCallEnds";
import { rangeChains, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { isSoleReference } from "./spillCandidate";

const CALL_NAME_END = /[\w.$]/;
const CALL_NAME_BEFORE = /[A-Za-z_][\w.]*\s*$/;
const ARGUMENT_OPENERS: ReadonlySet<string> = new Set(["(", ","]);
const ARGUMENT_CLOSERS: ReadonlySet<string> = new Set([",", ")"]);
const NEVER = (): boolean => false;
// Aggregates reading each argument once, in written order.
const IN_ORDER_READERS: ReadonlySet<string> = new Set(["SUM", "COUNT", "COUNTA", "PRODUCT", "MAX", "MIN", "AVERAGE"]);
// Calls an end's position may use: each reads only its own arguments, once.
const POSITION_CALLS: ReadonlySet<string> = new Set([
  "RAND",
  "RANDBETWEEN",
  "INT",
  "IF",
  "CHOOSE",
  "ROUND",
  "ROUNDUP",
  "ROUNDDOWN",
  "TRUNC",
  "MOD",
  "ABS",
  "IFERROR",
]);
const LOGICALS: ReadonlySet<string> = new Set(["TRUE", "FALSE"]);
// An array position lifts INDEX over its elements, drawing once per element.
const ARRAY_BRACES: ReadonlySet<string> = new Set(["{", "}"]);
const REFERENCE_CALL = /(?<![\w.$])(?:INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/i;
// A range operand that is a call or a bracket, which only the resolvers this shape bypasses read.
const RANGE_CALL_OPERAND = /\)\s*:|:\s*(?:[A-Za-z_][\w.]*\s*)?\(/;
// A call on a call's answer, such as `LAMBDA(x,x)(1)`, is evaluated apart from the formula's reading.
const CALLED_ANSWER = /\)\s*\(/;
// The ends whose first argument is the reference they pick from, checked as written (`referenceCallName`).
const REFERENCE_FIRST: ReadonlySet<string> = new Set(["INDEX", "OFFSET"]);

/** A drawing chain written as a whole argument: its span in the formula, and each operand's text. */
interface DrawnChain {
  readonly first: number;
  readonly end: number;
  readonly operands: readonly { readonly text: string; readonly at: number }[];
}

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

/** The `(` of the call `blanked`'s characters `first`..`end` (exclusive) are one whole argument of; -1 for any other span. */
function argumentCallTest(blanked: string): (first: number, end: number) => number {
  const calls = innermostCalls(blanked);
  return (first, end) => {
    const before = blanked.slice(0, first).trimEnd().at(-1) ?? "";
    const after = blanked.slice(end).trimStart()[0] ?? "";
    return ARGUMENT_OPENERS.has(before) && ARGUMENT_CLOSERS.has(after) ? (calls[first] ?? -1) : -1;
  };
}

/** Where each token of `tokens` starts in the text they spell. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((start, token) => (starts.push(start), start + token.text.length), 0);
  return starts;
}

/** Each drawing chain of `formula` written as a whole argument of a call, as its span and its operands' texts. */
function drawnChains(formula: string, isArgument: (first: number, end: number) => boolean): DrawnChain[] {
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens);
  const endOf = (index: number): number => (starts[index] ?? 0) + (tokens[index]?.text.length ?? 0);
  const spelled = ({ first, last }: Pick<RangeOperand, "first" | "last">): string => formula.slice(starts[first], endOf(last));
  return rangeChains(tokens).flatMap(({ operands }) => {
    const span = { first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0 };
    const [first, end] = [starts[span.first] ?? 0, endOf(span.last)];
    if (!isDrawnRangeChain(spelled(span)) || !isArgument(first, end)) return [];
    return [{ first, end, operands: operands.map((operand) => ({ text: spelled(operand), at: starts[operand.first] ?? 0 })) }];
  });
}

/** Whether `position` is written only of numbers, text, logicals, errors, operators and the calls `POSITION_CALLS`. */
function isPlainPosition(position: string): boolean {
  const tokens = formulaTokens(position, SPREADSHEET_ERRORS).filter(({ text }) => text.trim() !== "");
  return tokens.every(({ kind, text }, at) => {
    if (kind === "sheet" || ARRAY_BRACES.has(text)) return false;
    if (kind !== "word") return true;
    const name = text.toUpperCase();
    return tokens[at + 1]?.text === "(" ? POSITION_CALLS.has(name) : LOGICALS.has(name);
  });
}

/** Whether the call end `call`, named `name`, picks from a reference drawing nothing with plain positions. */
function isPlainCall(call: string, name: string): boolean {
  const args = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1));
  const picksFrom = REFERENCE_FIRST.has(name) ? 1 : 0;
  return !args.slice(0, picksFrom).some(draws) && args.slice(picksFrom).every(isPlainPosition);
}

/** Whether every operand of `chain` is a written reference or a call end written plainly (`isPlainCall`). */
function hasPlainEnds({ operands }: DrawnChain): boolean {
  return operands.every(({ text }) => {
    const operand = text.trim();
    const name = referenceCallName(operand);
    return name === null ? isSoleReference(operand) : isPlainCall(operand, name);
  });
}

/** `text` with each of `chains` written as spaces. */
const withChainsBlank = (text: string, chains: readonly DrawnChain[]): string =>
  chains.reduce((blank, { first, end }) => blank.slice(0, first) + " ".repeat(end - first) + blank.slice(end), text);

/** Whether the call whose `(` is at `open` of literal-blanked `blanked` is an in-order aggregate in no bracket. */
function isTopLevelAggregate(blanked: string, open: number): boolean {
  const nameStart = blanked.slice(0, open).search(CALL_NAME_BEFORE);
  if (nameStart === -1 || !IN_ORDER_READERS.has(blanked.slice(nameStart, open).trim().toUpperCase())) return false;
  return codeUnits(blanked.slice(0, nameStart)).every((char) => char !== "(" && char !== "{");
}

/** Whether literal-blanked `blanked` holds a union: a comma directly inside a bracket that is no call's. */
function holdsUnion(blanked: string): boolean {
  const opened: boolean[] = [];
  const last = { written: "" };
  return codeUnits(blanked).some((char) => {
    const inGroup = opened.at(-1) === true;
    if (char === "(") opened.push(!CALL_NAME_END.test(last.written));
    else if (char === "{") opened.push(false);
    else if (char === ")" || char === "}") opened.pop();
    if (char.trim() !== "") last.written = char;
    return char === "," && inGroup;
  });
}

/** Whether nothing outside `chains` is read by the resolvers this shape bypasses: no reference call, union or range
 *  ending at a call, and no call made on a call's answer. */
function readsOthersAlike(blanked: string, chains: readonly DrawnChain[]): boolean {
  const rest = withChainsBlank(blanked, chains);
  return ![CALLED_ANSWER, REFERENCE_CALL, RANGE_CALL_OPERAND].some((pattern) => pattern.test(rest)) && !holdsUnion(rest);
}

/** The start of each call ending one of `chains`. */
const chainEnds = (chains: readonly DrawnChain[]): Set<number> =>
  new Set(
    chains.flatMap(({ operands }) =>
      operands.flatMap(({ text, at }) => (referenceCallName(text.trim()) === null ? [] : [at + text.length - text.trimStart().length])),
    ),
  );

/** Whether the reference call starting at a position of `formula` is left for its reader rather than read ahead. */
export function readsInTurn(formula: string): (start: number) => boolean {
  if (!draws(formula)) return NEVER;
  const blanked = blankedLiterals(formula);
  const argumentCall = argumentCallTest(blanked);
  const chains = drawnChains(formula, (first, end) => argumentCall(first, end) !== -1);
  const open = chains[0] === undefined ? -1 : argumentCall(chains[0].first, chains[0].end);
  if (open === -1 || chains.some(({ first, end }) => argumentCall(first, end) !== open) || !isTopLevelAggregate(blanked, open)) return NEVER;
  if (draws(withChainsBlank(formula, chains)) || !chains.every(hasPlainEnds) || !readsOthersAlike(blanked, chains)) return NEVER;
  const ends = chainEnds(chains);
  return (start) => ends.has(start);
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
