/**
 * A bracketed reference beside the range operator is that reference, as Excel reads it: `(A1):B2` and `A1:(B2)` are
 * `A1:B2`, `(A1:B2):C3` the range chain `A1:B2:C3`; brackets inside brackets go one pair at a time (`((A1)):B2`). A
 * bracketed call is the call, beside a sheet or not: what it answers decides (`(IF(TRUE,A1:B2)):C3` is `A1:C3`).
 * Brackets only group, so they matter only for the sheet: a range chain with an operand naming a sheet keeps them, since
 * `(Sheet2!A1):B2` leaves B2 on the formula's own sheet while `Sheet2!A1:B2` would not. A sheet named among a call's
 * arguments does not count only in a chain whose every operand is plain (cells, or one call `isPlainCall` permits), in
 * a formula binding no names: a name, a function a name stands for, whole rows or columns, a row number, a literal or
 * an invocation is read after brackets are. Every range chain naming a sheet, written plainly or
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

const BINDING_CALLS = new Set(["LET", "LAMBDA"]);

/** Whether any LET or LAMBDA is called in `tokens`: a name it binds can stand for a call of anything. */
const bindsNames = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => token.kind === "word" && BINDING_CALLS.has(token.text.toUpperCase()) && isOther(tokens[index + 1], "("));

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

/** The name a call operand calls, brackets around it left aside (`(IF(…))` calls IF). */
const calledName = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): string =>
  tokens.slice(first, last + 1).find((token) => token.kind === "word")?.text ?? "";

/** How many calls an operand's tokens hold: a name followed by its argument list. */
const callCount = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): number =>
  tokens.slice(first, last + 1).filter((token, index, inside) => token.kind === "word" && isOther(inside[index + 1], "(")).length;

// The calls a chain reads as the reference they reach, blank or not. IFERROR and IFNA are left out: beside `:` a blank
// cell they reach is read as a value (`=SUM(B2:IFNA(A11,1))`), with or without brackets.
const READ_AS_REFERENCE: ReadonlySet<string> = new Set(["CHOOSE", "IF", "IFS", "SWITCH", "INDEX", "OFFSET", "INDIRECT"]);

/** Whether a call operand is read where it is written: one call from READ_AS_REFERENCE, its arguments holding no call
 *  (a blank cell a nested OFFSET or INDIRECT reaches is read as a value beside `:`), its argument list ending it. */
const isPlainCall = (tokens: readonly FormulaToken[], operand: RangeOperand): boolean =>
  READ_AS_REFERENCE.has(calledName(tokens, operand).toUpperCase()) && callCount(tokens, operand) === 1 && !isOther(tokens[operand.last + 1], "(");

/** Whether an operand is one the chain reads where it is written: cells (in brackets or not, on a named sheet or not)
 *  not just after a closing bracket, or one call as `isPlainCall` permits. Whole rows and columns, names, literals,
 *  invocations and any other call are not. */
function isPlainOperand(tokens: readonly FormulaToken[], operand: RangeOperand): boolean {
  if (isOther(tokenBefore(tokens, operand.first), ")")) return false;
  if (operand.kind === "call") return isPlainCall(tokens, operand);
  const inside = operand.bracketed ? tokens.slice(operand.first + 1, operand.last) : tokens.slice(operand.first, operand.last + 1);
  return operand.kind === "reference" && inside.every(isCellPart);
}

/** Whether a chain is read where it is written: each operand plain. A name is bound, a row number paired and an
 *  invocation called only after brackets are read, so in any other chain a sheet among a call's arguments still counts. */
const isReadAsWritten = (tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): boolean =>
  operands.every((operand) => isPlainOperand(tokens, operand));

/** Whether an operand names a sheet a neighbour's brackets guard against (`(Sheet2!A1):B2`). A sheet named among a
 *  call's arguments reaches no neighbour in a chain read as written: the call's reference is written in on its sheet. */
const carriesSheet = (operand: RangeOperand, asWritten: boolean): boolean => operand.namesSheet && (operand.kind !== "call" || !asWritten);

/** The first bracketed operand of a range chain that goes without its brackets, or undefined. */
function droppableOperand(tokens: readonly FormulaToken[]): RangeOperand | undefined {
  const binds = bindsNames(tokens);
  return rangeChains(tokens)
    .flatMap(({ operands }) => {
      const asWritten = !binds && isReadAsWritten(tokens, operands);
      const namesSheet = operands.some((operand) => carriesSheet(operand, asWritten));
      return operands.filter((operand) => isDroppable(tokens, operand, namesSheet));
    })
    .at(0);
}

/** The tokens with `operand`'s brackets, and the spaces just inside them, left out. */
function withoutBrackets(tokens: readonly FormulaToken[], { first, last }: RangeOperand): FormulaToken[] {
  const inside = tokens.slice(first + 1, last);
  const start = inside.findIndex((token) => !isWhitespace(token));
  const end = inside.findLastIndex((token) => !isWhitespace(token));
  return [...tokens.slice(0, first), ...inside.slice(start, end + 1), ...tokens.slice(last + 1)];
}

/** The tokens with every droppable operand's brackets left out, one pair at a time. */
function withAllDropped(tokens: readonly FormulaToken[]): readonly FormulaToken[] {
  const operand = droppableOperand(tokens);
  return operand === undefined ? tokens : withAllDropped(withoutBrackets(tokens, operand));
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
