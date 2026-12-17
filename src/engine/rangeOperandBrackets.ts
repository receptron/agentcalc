/**
 * A bracketed reference beside the range operator is that reference, as Excel reads it: `(A1):B2` and `A1:(B2)` are
 * `A1:B2`, `(A1:B2):C3` the range chain `A1:B2:C3`; brackets inside brackets go one pair at a time (`((A1)):B2`). A
 * bracketed call is the call, beside a sheet or not: what it answers decides (`(IF(TRUE,A1:B2)):C3` is `A1:C3`).
 * Brackets only group, so they matter only for the sheet: a range chain with an operand naming a sheet keeps them, since
 * `(Sheet2!A1):B2` leaves B2 on the formula's own sheet while `Sheet2!A1:B2` would not. A sheet named among a call's
 * arguments does not count only in a chain whose every operand is plain (cells, or one call `isPlainCall` permits), in
 * a formula calling no LET or LAMBDA, with no intersection beside it: a name left after defined names are written in,
 * whole rows or columns, a row number, a literal, an invocation or an intersection is read after brackets are. Every
 * range chain naming a sheet, written plainly or
 * not, is written with its ends on their one sheet (`A1:Sheet2!B2` on Sheet2 is
 * `Sheet2!A1:B2`; `Sheet2!A1:Sheet1!B2` is #VALUE!), as is a call's answer written in beside `:`. What is a
 * reference, and on which sheet, is rangeOperands.ts's to say. Pure.
 */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isOnExcelGrid } from "./excelGrid";
import { endKind } from "./referenceRuns";
import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { chainSheet, rangeChains, wholeReference, writtenDecision, type RangeChain, type RangeOperand } from "./rangeOperands";
import { quotedSheetName } from "./sheetNameQuoting";
import { isSpreadsheetError, SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const RANGE_OPERATOR = ":";
const SHEET_MARK = "!";
const VALUE_ERROR = "#VALUE!";

const textOf = (tokens: readonly FormulaToken[]): string => tokens.map((token) => token.text).join("");

/** The nearest token before `at` that is no space, or undefined. */
function tokenBefore(tokens: readonly FormulaToken[], at: number): FormulaToken | undefined {
  let index = at - 1;
  while (index >= 0 && isWhitespace(tokens[index])) index -= 1;
  return tokens[index];
}

/** The nearest token after `at` that is no space, or undefined: the evaluator reads `OFFSET (A1)` as a call too. */
function tokenAfter(tokens: readonly FormulaToken[], at: number): FormulaToken | undefined {
  let index = at + 1;
  while (index < tokens.length && isWhitespace(tokens[index])) index += 1;
  return tokens[index];
}

/** Whether the word at `index` is a call: its argument list follows, after any spaces. */
const isCalled = (tokens: readonly FormulaToken[], index: number): boolean => tokens[index]?.kind === "word" && isOther(tokenAfter(tokens, index), "(");

const BINDING_CALLS = new Set(["LET", "LAMBDA"]);

/** Whether any LET or LAMBDA is called in `tokens`: a name it binds can stand for a call of anything. */
const bindsNames = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => BINDING_CALLS.has(token.text.toUpperCase()) && isCalled(tokens, index));

/** Whether a bracketed operand of a chain goes without its brackets: one call (which may answer a reference,
 *  `(IF(TRUE,A1:B2)):C3`, written in on its sheet), or a reference in a chain naming no sheet. Brackets just after a
 *  closing bracket are a call's arguments (`LAMBDA(x,x)(A1)`), never a group. */
function isDroppable(tokens: readonly FormulaToken[], operand: RangeOperand, chainNamesSheet: boolean): boolean {
  if (!operand.bracketed || isOther(tokenBefore(tokens, operand.first), ")")) return false;
  return operand.kind === "call" || (operand.kind === "reference" && !chainNamesSheet);
}

const isCellPart = (token: FormulaToken): boolean =>
  isWhitespace(token) ||
  isOther(token, "(") ||
  isOther(token, ")") ||
  token.kind === "sheet" ||
  isOther(token, SHEET_MARK) ||
  isOther(token, RANGE_OPERATOR) ||
  (isOnExcelGrid(token.text) && endKind(token.text) === "cell");

/** The index of the word a call operand calls, brackets around it left aside (`(IF(…))` calls IF), or -1. */
const calledAt = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): number => {
  const index = tokens.slice(first, last + 1).findIndex((token) => token.kind === "word");
  return index === -1 ? -1 : first + index;
};

/** The index of the bracket closing the argument list of the call at `at`, or -1. */
function argumentsClose(tokens: readonly FormulaToken[], at: number): number {
  const depth = { at: 0 };
  const close = tokens.slice(at + 1).findIndex((token) => {
    if (isOther(token, "(")) depth.at += 1;
    if (isOther(token, ")")) depth.at -= 1;
    return isOther(token, ")") && depth.at === 0;
  });
  return close === -1 ? -1 : at + 1 + close;
}

const isGrouping = (token: FormulaToken | undefined, bracket: string): boolean => token !== undefined && (isWhitespace(token) || isOther(token, bracket));

/** Whether the call at `at` is the whole operand: only brackets and spaces around it (not `((1:2) : OFFSET(A1))`). */
function spansOperand(tokens: readonly FormulaToken[], at: number, { first, last }: RangeOperand): boolean {
  const close = argumentsClose(tokens, at);
  if (close === -1) return false;
  return tokens.slice(first, at).every((token) => isGrouping(token, "(")) && tokens.slice(close + 1, last + 1).every((token) => isGrouping(token, ")"));
}

/** How many calls an operand's tokens hold: a name followed by its argument list. */
const callCount = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): number =>
  Array.from({ length: last - first + 1 }, (_, offset) => first + offset).filter((index) => isCalled(tokens, index)).length;

// The calls a chain reads as the reference they reach, blank or not. IFERROR and IFNA are left out: beside `:` a blank
// cell they reach is read as a value (`=SUM(B2:IFNA(A11,1))`), with or without brackets.
const READ_AS_REFERENCE: ReadonlySet<string> = new Set(["CHOOSE", "IF", "IFS", "SWITCH", "INDEX", "OFFSET", "INDIRECT"]);

/** Whether a call operand is read where it is written: one call from READ_AS_REFERENCE and nothing else, its arguments holding no call
 *  (a blank cell a nested OFFSET or INDIRECT reaches is read as a value beside `:`), its argument list ending it. */
function isPlainCall(tokens: readonly FormulaToken[], operand: RangeOperand): boolean {
  const at = calledAt(tokens, operand);
  if (at === -1 || !READ_AS_REFERENCE.has(tokens[at]?.text.toUpperCase() ?? "")) return false;
  return callCount(tokens, operand) === 1 && spansOperand(tokens, at, operand) && !isOther(tokenAfter(tokens, operand.last), "(");
}

/** Whether an operand is one the chain reads where it is written: cells (in brackets or not, on a named sheet or not)
 *  not just after a closing bracket, or one call as `isPlainCall` permits. Whole rows and columns, names, literals,
 *  invocations and any other call are not. */
function isPlainOperand(tokens: readonly FormulaToken[], operand: RangeOperand): boolean {
  if (isOther(tokenBefore(tokens, operand.first), ")")) return false;
  if (operand.kind === "call") return isPlainCall(tokens, operand);
  const inside = operand.bracketed ? tokens.slice(operand.first + 1, operand.last) : tokens.slice(operand.first, operand.last + 1);
  return operand.kind === "reference" && inside.every(isCellPart);
}

/** Whether a chain is read where it is written: each operand plain. A LET name is bound, a row number paired and an
 *  invocation called only after brackets are read, so in any other chain a sheet among a call's arguments still counts. */
const isReadAsWritten = (tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): boolean =>
  operands.every((operand) => isPlainOperand(tokens, operand));

// What may stand across a space from a chain without the space being the intersection operator.
const OPENS_BEFORE: ReadonlySet<string> = new Set(["(", ",", ";", "+", "-", "*", "/", "^", "&", "=", "<", ">"]);
const CLOSES_AFTER: ReadonlySet<string> = new Set([")", ",", ";", "+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);

const isOneOf = (token: FormulaToken | undefined, texts: ReadonlySet<string>): boolean => token?.kind === "other" && texts.has(token.text);

/** Whether a space beside the chain may intersect it with an operand across it (`CHOOSE(…):(B12) A11:A12`): the
 *  intersection is read before a call's answer is written in, so such a chain keeps main's reading. */
function besideIntersection(tokens: readonly FormulaToken[], first: number, last: number): boolean {
  const spaced = (index: number): boolean => tokens[index] !== undefined && isWhitespace(tokens[index]);
  const before = tokenBefore(tokens, first);
  const after = tokenAfter(tokens, last);
  return (
    (spaced(first - 1) && before !== undefined && !isOneOf(before, OPENS_BEFORE)) || (spaced(last + 1) && after !== undefined && !isOneOf(after, CLOSES_AFTER))
  );
}

/** Whether an operand names a sheet a neighbour's brackets guard against (`(Sheet2!A1):B2`). A sheet named among a
 *  call's arguments reaches no neighbour in a chain read as written: the call's reference is written in on its sheet. */
const carriesSheet = (operand: RangeOperand, asWritten: boolean): boolean => operand.namesSheet && (operand.kind !== "call" || !asWritten);

/** Whether a chain is read as written: each operand plain, in a formula binding no names, no intersection beside it. */
function chainAsWritten(tokens: readonly FormulaToken[], operands: readonly RangeOperand[], binds: boolean): boolean {
  const [first, last] = [operands[0]?.first ?? 0, operands.at(-1)?.last ?? 0];
  return !binds && !besideIntersection(tokens, first, last) && isReadAsWritten(tokens, operands);
}

/** A chain's bracketed operands that go without their brackets. */
function chainDroppable(tokens: readonly FormulaToken[], operands: readonly RangeOperand[], binds: boolean): RangeOperand[] {
  const asWritten = chainAsWritten(tokens, operands, binds);
  const namesSheet = operands.some((operand) => carriesSheet(operand, asWritten));
  return operands.filter((operand) => isDroppable(tokens, operand, namesSheet));
}

const holdsOperand = (outer: RangeOperand, inner: RangeOperand): boolean => outer !== inner && outer.first <= inner.first && inner.last <= outer.last;

/** Whether dropping an operand's brackets leaves its chain's other decisions as they were: it is plain and names no
 *  sheet, so it adds only plain operands naming none, and no operand another chain would drop is inside it. */
const keepsChain = (tokens: readonly FormulaToken[], operand: RangeOperand, droppable: readonly RangeOperand[]): boolean =>
  !operand.namesSheet && isPlainOperand(tokens, operand) && !droppable.some((other) => holdsOperand(operand, other));

/** The operands to drop together, as one pair at a time would take them: the first one, and each after it in the same
 *  chain while every one before leaves that chain as it was. */
function droppableOperands(tokens: readonly FormulaToken[]): RangeOperand[] {
  const binds = bindsNames(tokens);
  const perChain = rangeChains(tokens).map(({ operands }) => chainDroppable(tokens, operands, binds));
  const all = perChain.flat();
  const first = perChain.find((droppable) => droppable.length > 0) ?? [];
  const breaking = first.findIndex((operand) => !keepsChain(tokens, operand, all));
  return breaking === -1 ? first : first.slice(0, Math.max(breaking, 1));
}

/** An operand's tokens without its brackets and the spaces just inside them. */
function unbracketed(tokens: readonly FormulaToken[], { first, last }: RangeOperand): FormulaToken[] {
  const inside = tokens.slice(first + 1, last);
  const start = inside.findIndex((token) => !isWhitespace(token));
  const end = inside.findLastIndex((token) => !isWhitespace(token));
  return inside.slice(start, end + 1);
}

/** The tokens with each of `operands` (disjoint, in order) written without its brackets. */
function withoutBrackets(tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): FormulaToken[] {
  const pieces: FormulaToken[][] = [];
  const cursor = { at: 0 };
  operands.forEach((operand) => {
    pieces.push(tokens.slice(cursor.at, operand.first), unbracketed(tokens, operand));
    cursor.at = operand.last + 1;
  });
  pieces.push(tokens.slice(cursor.at));
  return pieces.flat();
}

/** The tokens with every droppable operand's brackets left out, a chain's at a time, so a long chain of bracketed
 *  operands costs one reading of the chains rather than one per pair. */
function withAllDropped(tokens: readonly FormulaToken[]): readonly FormulaToken[] {
  const operands = droppableOperands(tokens);
  return operands.length === 0 ? tokens : withAllDropped(withoutBrackets(tokens, operands));
}

/** A formula body (no leading `=`) with each bracketed reference or call beside a range operator written without its
 *  brackets, as `droppableOperand` finds them; the same string when there is none. */
export function withRangeOperandBracketsDropped(body: string, tokens?: readonly FormulaToken[]): string {
  if (!body.includes("(") || !body.includes(RANGE_OPERATOR)) return body;
  const read = tokens ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const dropped = withAllDropped(read);
  return dropped === read ? body : textOf(dropped);
}

interface Rewrite {
  readonly first: number;
  readonly last: number;
  readonly text: string;
}

/** What a chain naming a sheet is written as: its ends on their one sheet (`Sheet2!A1:B2`, every end named in a longer
 *  chain, which rangeChainBounds.ts then bounds), #VALUE! for references on two sheets, the error a value or error
 *  written in it decides; undefined to leave it as written. */
function sheetedChain(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): Rewrite | undefined {
  const { operands } = chain;
  if (!operands.some((operand) => operand.namesSheet)) return undefined;
  const text = chainText(tokens, chain, own);
  const [first, last] = [operands[0]?.first ?? 0, operands.at(-1)?.last ?? 0];
  return text === undefined || text === textOf(tokens.slice(first, last + 1)) ? undefined : { first, last, text };
}

/** A chain's text as `chainSheet` or `writtenDecision` answers it, or undefined when neither can yet. */
function chainText(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): string | undefined {
  const onSheet = chainSheet(tokens, chain, own);
  if (onSheet === "two sheets") return VALUE_ERROR;
  return onSheet === undefined ? writtenDecision(tokens, chain, own) : onSheetText(onSheet.sheet, onSheet.ends);
}

/** Ends on one sheet as one reference: the sheet once before two ends, else before each. */
const onSheetText = (sheet: string, ends: readonly string[]): string =>
  ends.length === 2 ? `${sheet}${SHEET_MARK}${ends.join(RANGE_OPERATOR)}` : ends.map((end) => `${sheet}${SHEET_MARK}${end}`).join(RANGE_OPERATOR);

const holds = (outer: Rewrite, inner: Rewrite): boolean => outer !== inner && outer.first <= inner.first && inner.last <= outer.last;

/** A formula body with each range chain that names a sheet written with its ends on their one sheet, or #VALUE! where
 *  its references are on two (`chainSheet`); `own` is the formula's sheet, null when unknown. The same string when
 *  there is none. */
export function withSheetedChainsWritten(body: string, own: string | null, read?: readonly FormulaToken[]): string {
  if (!body.includes(SHEET_MARK) || !body.includes(RANGE_OPERATOR)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const rewrites = rangeChains(tokens).flatMap((chain) => sheetedChain(tokens, chain, own) ?? []);
  const outermost = rewrites.filter((rewrite) => !rewrites.some((other) => holds(other, rewrite))).toSorted((left, right) => left.first - right.first);
  if (outermost.length === 0) return body;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  outermost.forEach(({ first, last, text }) => {
    pieces.push(textOf(tokens.slice(cursor.at, first)), text);
    cursor.at = last + 1;
  });
  pieces.push(textOf(tokens.slice(cursor.at)));
  return pieces.join("");
}

/** The index of the token starting at `offset` of the text `tokens` were cut from, or -1. */
function tokenAt(tokens: readonly FormulaToken[], offset: number): number {
  const at = { offset: 0 };
  return tokens.findIndex((token) => {
    const found = at.offset === offset;
    at.offset += token.text.length;
    return found;
  });
}

/** Whether the range chain holding the token at `index` names a sheet. */
const chainNamesSheetAt = (tokens: readonly FormulaToken[], index: number): boolean =>
  rangeChains(tokens).some(
    ({ operands }) => operands.some(({ first, last }) => first <= index && index <= last) && operands.some((operand) => operand.namesSheet),
  );

/** `before`, the reference a call answered and `after` joined, where the reference stands in a range chain naming a
 *  sheet: written bracketed on its sheet (the formula's own, `own`, when it names none) and the chain read as
 *  `withSheetedChainsWritten` reads it. Null when the chain names no sheet, `own` is unknown, or the answer is an error.
 *  `before` and `after` are in the evaluator's form (evaluatorFormTokens.ts). */
export function joinedOnSheets(before: string, reference: string, after: string, own: string | null): string | null {
  const answer = formulaTokens(reference, SPREADSHEET_ERRORS);
  if (own === null || isSpreadsheetError(reference.trim()) || wholeReference(answer) === null) return null;
  const tokens = evaluatorFormTokens(before + reference + after);
  const at = tokenAt(tokens, before.length);
  if (at === -1 || !chainNamesSheetAt(tokens, at)) return null;
  const onSheet = answer.some((token) => isOther(token, SHEET_MARK)) ? reference : `${quotedSheetName(own)}${SHEET_MARK}${reference}`;
  const joined = `${before}(${onSheet})${after}`;
  return withSheetedChainsWritten(joined, own, evaluatorFormTokens(joined));
}
