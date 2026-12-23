/**
 * A formula's line breaks (what Alt+Enter types in Excel's formula bar) read as the spaces they stand for, except inside
 * a text literal ("…"), a quoted sheet name ('…') or a bracket (a table's column, which may hold a line break, or a
 * workbook's name), where they are characters. Pure.
 */

import { EXCEL_QUOTES } from "./stringLiterals";
import { closingBracket } from "./structuredReferenceSyntax";

const LINE_BREAK = /\r\n?|\n/g;
const HAS_LINE_BREAK = /[\r\n]/;
const KEPT_START = /["'[]/g;

/** The end of the piece kept as written that starts at `start`, or null where none starts there. An unclosed `[` keeps
 *  the rest, as an unclosed quote does: the scan for its `]` reached the end, and scanning again from each later `[`
 *  would grow with the square of their count. */
function keptPieceEnd(formula: string, start: number): number | null {
  const char = formula[start];
  if (char === "[") {
    const close = closingBracket(formula, start);
    return close < 0 ? formula.length : close + 1;
  }
  return char === '"' || char === "'" ? EXCEL_QUOTES(formula, start) : null;
}

/** The index of the next character that may start a kept piece after `from`, or the formula's end. */
function nextKeptStart(formula: string, from: number): number {
  KEPT_START.lastIndex = from + 1;
  return KEPT_START.exec(formula)?.index ?? formula.length;
}

/** `formula` with every line break outside a text literal, quoted sheet name or bracket read as a space. */
export function lineBreaksAsSpaces(formula: string): string {
  if (!HAS_LINE_BREAK.test(formula)) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const keptEnd = keptPieceEnd(formula, cursor.at);
    const end = keptEnd ?? nextKeptStart(formula, cursor.at);
    const piece = formula.slice(cursor.at, end);
    pieces.push(keptEnd === null ? piece.replace(LINE_BREAK, " ") : piece);
    cursor.at = end;
  }
  return pieces.join("");
}
