/**
 * A bracketed reference beside the range operator is that reference, as Excel reads it: `(A1):B2` and `A1:(B2)` are
 * `A1:B2`, `(A1:B2):C3` the range chain `A1:B2:C3`; brackets inside brackets go one pair at a time (`((A1)):B2`). A
 * bracketed call is the call: what it answers decides (`(IF(TRUE,A1:B2)):C3` is `A1:C3`).
 * Brackets only group, so they matter only for the sheet: a range chain naming a sheet anywhere keeps them, since
 * `(Sheet2!A1):B2` leaves B2 on the formula's own sheet while `Sheet2!A1:B2` would not. What is a reference is
 * rangeOperands.ts's to say. Pure.
 */

import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { rangeChains, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const RANGE_OPERATOR = ":";

const textOf = (tokens: readonly FormulaToken[]): string => tokens.map((token) => token.text).join("");

/** The first bracketed operand of a range chain that names no sheet, when it holds a reference or one call (which may
 *  answer one, `(IF(TRUE,A1:B2)):C3`), or undefined. */
function droppableOperand(tokens: readonly FormulaToken[]): RangeOperand | undefined {
  return rangeChains(tokens)
    .filter(({ operands }) => !operands.some((operand) => operand.namesSheet))
    .flatMap(({ operands }) => operands)
    .find((operand) => operand.bracketed && (operand.kind === "reference" || operand.kind === "call"));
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
