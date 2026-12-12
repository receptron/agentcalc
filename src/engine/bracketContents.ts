/**
 * A formula with what stands inside each `[…]` taken out: a table's column names (`T[Col 1]`, `[@[Q'''#1]]`)
 * and a workbook's name (`[Book1]Sheet1!A1`) follow their own spelling, `'` escaping the next character, so
 * the rules for operands, brackets and quotes read only what stands outside them. Pure.
 */

import { endOfApostrophes, endOfExcelLiteral } from "./stringLiterals";
import { closingBracket } from "./structuredReferenceSyntax";

const QUOTE = '"';
const APOSTROPHE = "'";

/** The end of the piece starting at `start`, and what stands for it: a bracket's contents emptied, anything else as written. */
function pieceAt(body: string, start: number): { end: number; written: string } {
  const char = body[start] ?? "";
  const close = char === "[" ? closingBracket(body, start) : -1;
  if (close >= 0) return { end: close + 1, written: "[]" };
  const end = char === QUOTE ? endOfExcelLiteral(body, start) : char === APOSTROPHE ? endOfApostrophes(body, start) : start + 1;
  return { end, written: body.slice(start, end) };
}

/** `body` with each top-level `[…]` written as `[]`, quoted text and sheet names left whole; an unclosed `[` is left as it is. */
export function withBracketContentsEmptied(body: string): string {
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < body.length) {
    const piece = pieceAt(body, cursor.at);
    pieces.push(piece.written);
    cursor.at = piece.end;
  }
  return pieces.join("");
}
