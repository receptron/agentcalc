/**
 * Which error a formula answers when an operand in it errors. Excel evaluates the operands to the left
 * first (`operandsLeftOf`); the first of them that errors decides, else the operand that errored.
 * `evaluate` answers an operand's text as a value, an error as its error value.
 */

import { operandsLeftOf, type Span } from "./leftOperands";
import { blankedLiterals } from "./percentOperator";
import { errorCodeOf, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { CellValue } from "./types";

// A string literal or a number cannot fail; a rendered literal is not reread.
const CANNOT_FAIL = /^\s*(?:"_*"|'_*'|\(?-?[\d.]+(?:[eE][+-]?\d+)?\)?)\s*$/;

/** The error of the first span of `text` that evaluates to one, if any. */
function firstError(text: string, spans: Span[], evaluate: (operand: string) => CellValue): SpreadsheetErrorCode | null {
  const [span, ...rest] = spans;
  if (span === undefined) return null;
  const operand = text.slice(span.start, span.end);
  const code = CANNOT_FAIL.test(blankedLiterals(operand)) ? null : errorCodeOf(evaluate(operand));
  return code ?? firstError(text, rest, evaluate);
}

/** The error answered when the operand written at `at` in `expr` errors with `code`. */
export function errorAnsweredAt(expr: string, at: number, code: SpreadsheetErrorCode, evaluate: (operand: string) => CellValue): SpreadsheetErrorCode {
  const prefix = expr.slice(0, at);
  const spans = operandsLeftOf(prefix) ?? [];
  return firstError(prefix, spans, evaluate) ?? code;
}
