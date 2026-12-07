/**
 * A bracketed reference beside the range operator is that reference, as Excel reads it: `(A1):B2` and `A1:(B2)` are
 * `A1:B2`, `(A1:B2):C3` the range chain `A1:B2:C3`; brackets inside brackets go one pair at a time (`((A1)):B2`). A
 * bracketed call is the call, beside a sheet or not: what it answers decides (`(IF(TRUE,A1:B2)):C3` is `A1:C3`).
 * Brackets only group, so they matter only for the sheet: a range chain naming a sheet anywhere keeps them, since
 * `(Sheet2!A1):B2` leaves B2 on the formula's own sheet while `Sheet2!A1:B2` would not. Such a chain is written with
 * every end on its sheet (`Sheet2!A1:Sheet1!B2` is #VALUE!), as is a call's answer written in beside `:`. What is a
 * reference, and on which sheet, is rangeOperands.ts's to say. Pure.
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { chainSheet, rangeChains, wholeReference, type RangeChain, type RangeOperand } from "./rangeOperands";
import { quotedSheetName } from "./sheetNameQuoting";
import { isSpreadsheetError, SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const RANGE_OPERATOR = ":";
const SHEET_MARK = "!";
const VALUE_ERROR = "#VALUE!";

const textOf = (tokens: readonly FormulaToken[]): string => tokens.map((token) => token.text).join("");

/** Whether a bracketed operand of a chain goes without its brackets: one call (which may answer a reference,
 *  `(IF(TRUE,A1:B2)):C3`, written in on its sheet), or a reference in a chain naming no sheet. */
const isDroppable = (operand: RangeOperand, chainNamesSheet: boolean): boolean =>
  operand.bracketed && (operand.kind === "call" || (operand.kind === "reference" && !chainNamesSheet));

/** The first bracketed operand of a range chain that goes without its brackets, or undefined. */
function droppableOperand(tokens: readonly FormulaToken[]): RangeOperand | undefined {
  return rangeChains(tokens)
    .flatMap(({ operands }) => {
      const namesSheet = operands.some((operand) => operand.namesSheet);
      return operands.filter((operand) => isDroppable(operand, namesSheet));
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

const WRITTEN_END_KINDS: ReadonlySet<string> = new Set(["word", "number", "error"]);

/** Whether an operand is written as a reference run writes it (an end, perhaps after `Sheet!`, or a span of sheets):
 *  a chain of such operands is read by the rules for written chains (rangeChainSheets.ts, rangeChainBounds.ts). */
const isWritten = (tokens: readonly FormulaToken[], { first, last, bracketed, kind }: RangeOperand): boolean =>
  !bracketed &&
  kind !== "call" &&
  tokens
    .slice(first, last + 1)
    .every((token) => WRITTEN_END_KINDS.has(token.kind) || token.kind === "sheet" || isOther(token, SHEET_MARK) || isOther(token, RANGE_OPERATOR));

/** What a chain naming a sheet and holding an operand that is not written (brackets, a call, a text, a sign) is
 *  written as: every end on its sheet, #VALUE! for references on two sheets; undefined to leave it as written. */
function sheetedChain(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): Rewrite | undefined {
  const { operands } = chain;
  if (operands.every((operand) => isWritten(tokens, operand)) || !operands.some((operand) => operand.namesSheet)) return undefined;
  const onSheet = chainSheet(tokens, chain, own);
  if (onSheet === undefined) return undefined;
  const text = onSheet === "two sheets" ? VALUE_ERROR : onSheet.ends.map((end) => `${onSheet.sheet}${SHEET_MARK}${end}`).join(RANGE_OPERATOR);
  return { first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0, text };
}

const holds = (outer: Rewrite, inner: Rewrite): boolean => outer !== inner && outer.first <= inner.first && inner.last <= outer.last;

/** A formula body with each range chain that names a sheet and holds an operand that is not written written with
 *  every end on its sheet, or #VALUE! where its references are on two (`chainSheet`); `own` is the formula's sheet, null when
 *  unknown. The same string when there is none. */
export function withSheetedChainsWritten(body: string, own: string | null, read?: readonly FormulaToken[]): string {
  if (!body.includes("(") || !body.includes(SHEET_MARK) || !body.includes(RANGE_OPERATOR)) return body;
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
 *  `withSheetedChainsWritten` reads it. Null when the chain names no sheet, `own` is unknown, or the answer is an error. */
export function joinedOnSheets(before: string, reference: string, after: string, own: string | null): string | null {
  const answer = formulaTokens(reference, SPREADSHEET_ERRORS);
  if (own === null || isSpreadsheetError(reference.trim()) || wholeReference(answer) === null) return null;
  const tokens = formulaTokens(before + reference + after, SPREADSHEET_ERRORS);
  const at = tokenAt(tokens, before.length);
  if (at === -1 || !chainNamesSheetAt(tokens, at)) return null;
  const onSheet = answer.some((token) => isOther(token, SHEET_MARK)) ? reference : `${quotedSheetName(own)}${SHEET_MARK}${reference}`;
  return withSheetedChainsWritten(`${before}(${onSheet})${after}`, own);
}
