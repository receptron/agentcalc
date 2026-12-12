/**
 * Where Excel's grammar lets an operator or a separator stand. The engine refuses a formula that
 * breaks these rules (`1**2`, `1,2`), and the xlsx export writes such a formula as its answer. Pure.
 */

import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { formulaTokens, isWhitespace, otherText, type FormulaToken } from "./formulaTokens";
import { operandsApart } from "./operandAdjacency";
import { formulaClosed } from "./closedFormula";
import { withBracketContentsEmptied } from "./bracketContents";

// Operators that take an operand on their left; `+` and `-` can also stand alone as signs.
const NEEDS_LEFT_OPERAND = new Set("*/^&=<>%");
const BINARY_OPERATORS = new Set("+-*/^&=<>");
// What may not follow a binary operator: the end of an argument, a row or a bracket.
const ENDS_A_PART = new Set(",;)}");
const COMPARISON_PAIRS = new Set(["<=", ">=", "<>"]);
// `#` ends a spilled range reference (`A1#`).
const ENDS_AN_OPERAND = new Set(")}%#");
// Operators, brackets, separators and spaces; anything else outside a literal is part of an operand to
// the rules here, such as a letter of a name Excel allows (`売上`) or `@`.
const EXCEL_PUNCTUATION = new Set("+-*/^&=<>%(),;:!{} \t\r\n");

/** Whether the token after `previous` stands where Excel allows it: an operator after an operand, nothing closing after an operator.
 *  `<>`, `<=` and `>=` are one operator only when nothing stands between their two characters (`< >` is not). */
function inPlace(previous: FormulaToken | undefined, token: FormulaToken, spaced: boolean): boolean {
  const text = otherText(token);
  const before = otherText(previous);
  if (text === null || before === null) return text === null || !NEEDS_LEFT_OPERAND.has(text) || previous !== undefined;
  if (!spaced && COMPARISON_PAIRS.has(before + text)) return true;
  if (NEEDS_LEFT_OPERAND.has(text) && !ENDS_AN_OPERAND.has(before)) return false;
  return !(BINARY_OPERATORS.has(before) && ENDS_A_PART.has(text));
}

/** Whether each separator stands where Excel reads it: `,` inside brackets, `;` between an array constant's rows. */
function separatorsInPlace(tokens: readonly FormulaToken[]): boolean {
  const open: string[] = [];
  return tokens.every((token) => {
    const text = otherText(token);
    if (text === "(" || text === "{") open.push(text);
    if (text === ")" || text === "}") open.pop();
    if (text === ",") return open.length > 0;
    return text !== ";" || open[open.length - 1] === "{";
  });
}

/** A character outside Excel's punctuation read as a word, so only real operators are judged. */
const asOperand = (token: FormulaToken): FormulaToken =>
  token.kind === "other" && !EXCEL_PUNCTUATION.has(token.text) ? { kind: "word", text: token.text } : token;

/** Whether each token outside whitespace stands where Excel allows it after the one before, whitespace between them noted. */
function solidTokensInPlace(tokens: readonly FormulaToken[]): boolean {
  const solid = tokens.flatMap((token, index) => (isWhitespace(token) ? [] : [{ token, index }]));
  return solid.every(({ token, index }, at) => {
    const previous = solid[at - 1];
    return inPlace(previous?.token, token, previous !== undefined && previous.index !== index - 1);
  });
}

/** Whether a formula's body (no leading `=`) puts every operator and separator where Excel's grammar allows, has an operator
 *  between every two operands that are not references meeting at a space, and closes every bracket and quote it opens. */
export function operatorsAndSeparatorsInPlace(body: string, read: readonly FormulaToken[] = formulaTokens(body, SPREADSHEET_ERRORS)): boolean {
  // What stands inside `[…]` (a table's column names, a workbook's name) is spelled by its own rules, not read here.
  const outside = body.includes("[") ? formulaTokens(withBracketContentsEmptied(body), SPREADSHEET_ERRORS) : read;
  const tokens = outside.map(asOperand);
  return solidTokensInPlace(tokens) && separatorsInPlace(tokens) && operandsApart(outside) && formulaClosed(outside);
}
