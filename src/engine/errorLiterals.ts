/**
 * Error values written in a formula: `=IF(A1="",#N/A,A1)`, `=IFERROR(#N/A,0)`.
 *
 * Excel reads `#N/A` there as the error itself, in any case. Without this the formula's text
 * came back (`=#DIV/0!+1` showed `#DIV/0!+1`) or the error read as text (`ISNA(#N/A)` FALSE).
 * A string literal's `#` is text and is skipped.
 */

import { stripOuterParens } from "./condition";
import { endOfStringLiteral } from "./expressionText";
import { SPREADSHEET_ERRORS, type SpreadsheetErrorCode } from "./spreadsheet-errors";

const escaped = (code: string): string => code.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// Longest first, so no code is cut short by another that begins it.
const CODE_SOURCE = [...SPREADSHEET_ERRORS]
  .toSorted((left, right) => right.length - left.length)
  .map(escaped)
  .join("|");
const ERROR_AT = new RegExp(`(?:${CODE_SOURCE})`, "iy");
const LONE_ERROR = new RegExp(`^(?:${CODE_SOURCE})$`, "i");
const ERROR_AT_END = new RegExp(`(?:${CODE_SOURCE})$`, "i");

const canonicalCode = (written: string): SpreadsheetErrorCode | undefined => SPREADSHEET_ERRORS.find((code) => code === written.toUpperCase());

/** The error written at `index`, or undefined when what stands there is no error value. */
function errorWrittenAt(expr: string, index: number): SpreadsheetErrorCode | undefined {
  ERROR_AT.lastIndex = index;
  const written = ERROR_AT.exec(expr)?.[0];
  return written === undefined ? undefined : canonicalCode(written);
}

/** The first error value written in `expr` outside its string literals, if any. */
export function firstWrittenError(expr: string): SpreadsheetErrorCode | undefined {
  const cursor = { at: 0 };
  while (cursor.at < expr.length) {
    const char = expr[cursor.at];
    if (char === '"' || char === "'") cursor.at = endOfStringLiteral(expr, cursor.at);
    else if (char === "#" && errorWrittenAt(expr, cursor.at) !== undefined) return errorWrittenAt(expr, cursor.at);
    else cursor.at += 1;
  }
  return undefined;
}

/** The error `expr` is, perhaps in brackets, when it is nothing else. */
export function loneWrittenError(expr: string): SpreadsheetErrorCode | undefined {
  const inner = stripOuterParens(expr).trim();
  return LONE_ERROR.test(inner) ? canonicalCode(inner) : undefined;
}

/** Where the error value written at the very end of `text` starts, or -1 when none ends it. */
export function errorStartBefore(text: string): number {
  const written = ERROR_AT_END.exec(text)?.[0];
  return written === undefined ? -1 : text.length - written.length;
}
