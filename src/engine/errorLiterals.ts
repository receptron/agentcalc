/**
 * Error values written in a formula: `=IF(A1="",#N/A,A1)`, `=IFERROR(#N/A,0)`.
 *
 * Excel reads `#N/A` there as the error itself, in any case. Without this the formula's text
 * came back (`=#DIV/0!+1` showed `#DIV/0!+1`) or the error read as text (`ISNA(#N/A)` FALSE).
 * A string literal's `#` is text and is skipped.
 */

import { stripOuterParens } from "./outerParens";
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

/** Length of the error value written at `index`, 0 when none is there. */
export function errorLengthAt(expr: string, index: number): number {
  ERROR_AT.lastIndex = index;
  return ERROR_AT.exec(expr)?.[0].length ?? 0;
}

/** The first error value written in `expr` outside its string literals and where it is, if any. */
export function firstWrittenErrorAt(expr: string): { code: SpreadsheetErrorCode; at: number } | undefined {
  const cursor = { at: 0 };
  while (cursor.at < expr.length) {
    const char = expr[cursor.at];
    const code = char === "#" ? errorWrittenAt(expr, cursor.at) : undefined;
    if (code !== undefined) return { code, at: cursor.at };
    cursor.at = char === '"' || char === "'" ? endOfStringLiteral(expr, cursor.at) : cursor.at + 1;
  }
  return undefined;
}

/** The first error value written in `expr` outside its string literals, if any. */
export const firstWrittenError = (expr: string): SpreadsheetErrorCode | undefined => firstWrittenErrorAt(expr)?.code;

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
