/**
 * Whether a formula's text surely answers a table of more than one cell, read from the text alone: an expression of
 * numbers, error literals, brackets, signs and arithmetic or comparison operators over exactly one `RANDARRAY` call
 * whose rows and columns are written as whole numbers. An operator over a table answers element by element, so the
 * whole answers a table of the call's size. Anything else is refused, safe or not. Pure.
 */

import { fitsInSheet } from "./cellArray";
import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";

const DRAWING_CALL = "RANDARRAY";
const MOST_SIZE_ARGUMENTS = 2;
const PLAIN_NUMBER = /^\d{1,15}(?:\.\d{1,15})?$/;
const WHOLE_NUMBER = /^\d{1,15}$/;
const SIGNS: ReadonlySet<string> = new Set(["+", "-"]);
const BINARY: ReadonlySet<string> = new Set(["+", "-", "*", "/", "^", "=", "<", ">", "<=", ">=", "<>"]);
const PAIRED_COMPARISONS: ReadonlySet<string> = new Set(["<=", ">=", "<>"]);
// A comparison split by spaces (`< =`) is not the operator its two characters spell, nor a name and a bracket split
// by spaces (`RANDARRAY (2)`) a call.
const SPLIT_OPERATOR = /[<>]\s+[=>]|RANDARRAY\s+\(/i;
// Brackets nested deeper are refused, so reading them cannot overflow the stack.
const MOST_DEPTH = 64;

/** A reading position over the text's tokens, spaces left out, and the tables the expression is known to hold. */
interface Scan {
  tokens: FormulaToken[];
  at: number;
  tables: number;
  depth: number;
}

const peek = (scan: Scan): FormulaToken | undefined => scan.tokens[scan.at];

/** Moves past the token just read. */
function advanced(scan: Scan): true {
  scan.at += 1;
  return true;
}

/** Takes the next token when it is the operator `text`. */
function takes(scan: Scan, text: string): boolean {
  const token = peek(scan);
  if (token?.kind !== "other" || token.text !== text) return false;
  scan.at += 1;
  return true;
}

/** The binary operator at the scan, two characters for `<=`, `>=` and `<>`; null for none. */
function binaryOperator(scan: Scan): string | null {
  const [first, second] = [scan.tokens[scan.at], scan.tokens[scan.at + 1]];
  if (first?.kind !== "other") return null;
  const pair = second?.kind === "other" ? first.text + second.text : "";
  const operator = PAIRED_COMPARISONS.has(pair) ? pair : first.text;
  if (!BINARY.has(operator)) return null;
  scan.at += operator.length;
  return operator;
}

/** The whole number of rows or columns written at the scan, at least one; null for anything else. */
function sizeArgument(scan: Scan): number | null {
  const token = peek(scan);
  if (token?.kind !== "number" || !WHOLE_NUMBER.test(token.text)) return null;
  scan.at += 1;
  const size = Number(token.text);
  return size >= 1 ? size : null;
}

/** Reads `RANDARRAY(rows[,columns])` at the scan: whether its table has more than one cell and fits the sheet. */
function drawingCall(scan: Scan): boolean {
  scan.at += 1;
  if (!takes(scan, "(")) return false;
  const sizes: number[] = [];
  do {
    const size = sizeArgument(scan);
    if (size === null || sizes.length === MOST_SIZE_ARGUMENTS) return false;
    sizes.push(size);
  } while (takes(scan, ","));
  const [rows = 1, columns = 1] = sizes;
  scan.tables += 1;
  return takes(scan, ")") && rows * columns > 1 && fitsInSheet(rows, columns);
}

/** Reads one operand: a number, an error literal, the drawing call or a bracketed expression, after any signs. */
function operand(scan: Scan): boolean {
  while (SIGNS.has(peek(scan)?.text ?? "") && peek(scan)?.kind === "other") scan.at += 1;
  const token = peek(scan);
  if (token?.kind === "number" && PLAIN_NUMBER.test(token.text)) return advanced(scan);
  if (token?.kind === "error") return advanced(scan);
  if (token?.kind === "word" && token.text.toUpperCase() === DRAWING_CALL) return drawingCall(scan);
  if (scan.depth === MOST_DEPTH || !takes(scan, "(")) return false;
  scan.depth += 1;
  const read = expression(scan) && takes(scan, ")");
  scan.depth -= 1;
  return read;
}

/** Reads operands joined by binary operators. */
function expression(scan: Scan): boolean {
  if (!operand(scan)) return false;
  while (binaryOperator(scan) !== null) {
    if (!operand(scan)) return false;
  }
  return true;
}

/** Whether `text` surely answers a table of more than one cell: see the file's comment. */
export function isDrawnTableExpression(text: string): boolean {
  if (SPLIT_OPERATOR.test(text)) return false;
  const scan: Scan = { tokens: formulaTokens(text).filter((token) => !isWhitespace(token)), at: 0, tables: 0, depth: 0 };
  return expression(scan) && scan.at === scan.tokens.length && scan.tables === 1;
}
