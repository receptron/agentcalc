/**
 * Which error a formula answers when an operand in it errors. Excel evaluates the operands to the left
 * first (`operandsLeftOf`); the first of them that fails decides, else the operand that errored. A left
 * operand fails when it is an error, or when it is text that is not a number and arithmetic takes it:
 * Excel reads an operator's left side as a number before it looks at the right (`="a"-NA()` is #VALUE!).
 */

import { operandsLeftOf, type Span } from "./leftOperands";
import { blankedLiterals } from "./percentOperator";
import { isSpreadsheetErrorValue, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** How an operand is read: `evaluate` answers its text as a value, an error as its error value (text
 *  spelling an error, `"#N/A"`, is text);
 *  `isNumberText` says whether arithmetic reads a text as a number. */
export interface OperandReader {
  evaluate: (operand: string) => CellValue;
  isNumberText: (text: string) => boolean;
}

const NUMBER = /^\s*\(?-?[\d.]+(?:[eE][+-]?\d+)?\)?\s*$/;
const LITERAL = /^\s*"_*"\s*$/;
const ARITHMETIC = "+-*/^";

/** The value of `operand`. A literal is read from its text, not reread as a formula. */
function operandValue(operand: string, reader: OperandReader): CellValue {
  if (!LITERAL.test(blankedLiterals(operand))) return reader.evaluate(operand);
  return operand.trim().slice(1, -1).replace(/\\(.)/g, "$1");
}

/** How the operand `span` of `text` fails, if it does. */
function failureOf(text: string, span: Span, reader: OperandReader): SpreadsheetErrorCode | null {
  const operand = text.slice(span.start, span.end);
  if (NUMBER.test(operand)) return null;
  const value = operandValue(operand, reader);
  if (isSpreadsheetErrorValue(value)) return value.code;
  const takenByArithmetic = ARITHMETIC.includes(text.slice(span.end).trimStart()[0] ?? "=");
  return takenByArithmetic && typeof value === "string" && !reader.isNumberText(value) ? "#VALUE!" : null;
}

/** The failure of the first span of `text` that fails, if any. */
function firstFailure(text: string, spans: Span[], reader: OperandReader): SpreadsheetErrorCode | null {
  const [span, ...rest] = spans;
  if (span === undefined) return null;
  return failureOf(text, span, reader) ?? firstFailure(text, rest, reader);
}

/** The error answered when the operand written at `at` in `expr` errors with `code`. */
export function errorAnsweredAt(expr: string, at: number, code: SpreadsheetErrorCode, reader: OperandReader): SpreadsheetErrorCode {
  const prefix = expr.slice(0, at);
  const spans = operandsLeftOf(prefix) ?? [];
  return firstFailure(prefix, spans, reader) ?? code;
}
