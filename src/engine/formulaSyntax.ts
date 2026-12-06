/**
 * Where Excel's grammar lets an operator or a separator stand. The engine refuses a formula that
 * breaks these rules (`1**2`, `1,2`), and the xlsx export writes such a formula as its answer. Pure.
 */

import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { formulaTokens, isWhitespace, otherText, type FormulaToken } from "./formulaTokens";

// Operators that take an operand on their left; `+` and `-` can also stand alone as signs.
const NEEDS_LEFT_OPERAND = new Set([..."*/^&=<>%"]);
const BINARY_OPERATORS = new Set([..."+-*/^&=<>"]);
// What may not follow a binary operator: the end of an argument, a row or a bracket.
const ENDS_A_PART = new Set([...",;)}"]);
const COMPARISON_PAIRS = new Set(["<=", ">=", "<>"]);
// `#` ends a spilled range reference (`A1#`).
export const ENDS_AN_OPERAND = new Set([...")}%#"]);
// Operators, brackets, separators and spaces; anything else outside a literal is part of an operand to
// the rules here, such as a letter of a name Excel allows (`売上`) or `@`.
export const EXCEL_PUNCTUATION = new Set([..."+-*/^&=<>%(),;:!{} \t\r\n"]);

/** Whether the token after `previous` stands where Excel allows it: an operator after an operand, nothing closing after an operator. */
export function inPlace(previous: FormulaToken | undefined, token: FormulaToken): boolean {
  const text = otherText(token);
  const before = otherText(previous);
  if (text === null || before === null) return text === null || !NEEDS_LEFT_OPERAND.has(text) || previous !== undefined;
  if (COMPARISON_PAIRS.has(before + text)) return true;
  if (NEEDS_LEFT_OPERAND.has(text) && !ENDS_AN_OPERAND.has(before)) return false;
  return !(BINARY_OPERATORS.has(before) && ENDS_A_PART.has(text));
}

/** Whether each separator stands where Excel reads it: `,` inside brackets, `;` between an array constant's rows. */
export function separatorsInPlace(tokens: readonly FormulaToken[]): boolean {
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

/** Whether a formula's body (no leading `=`) puts every operator and separator where Excel's grammar allows. */
export function operatorsAndSeparatorsInPlace(body: string, read: readonly FormulaToken[] = formulaTokens(body, SPREADSHEET_ERRORS)): boolean {
  const tokens = read.map(asOperand);
  const significant = tokens.filter((token) => !isWhitespace(token));
  return significant.every((token, index) => inPlace(significant[index - 1], token)) && separatorsInPlace(tokens);
}
