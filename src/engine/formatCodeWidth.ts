/**
 * ja-JP reads a full-width ASCII form in a number format code as its half-width counterpart:
 * `＃，＃＃０．００` is `#,##0.00`, `ｙｙｙｙ／ｍ／ｄ` a date code, `：` a time separator. Text written by a
 * literal stays as written: inside quotes, after `\`, the character of a fill `*x` or skip `_x`, and
 * a currency bracket's symbol. Pure, and length-preserving, so offsets into the code stay valid.
 */

import { halfWidthAscii } from "./widthText";

// A mark whose next character is written as it is: an escape, a fill, a skip.
const MARKS_BEFORE_LITERAL = new Set(["\\", "*", "_"]);

interface Piece {
  text: string;
  end: number;
}

/** The index of the first character at or after `from` that reads as `mark`, or -1. */
function indexOfMark(code: string, mark: string, from: number): number {
  const index = halfWidthAscii(code.slice(from)).indexOf(mark);
  return index === -1 ? -1 : from + index;
}

/** The whole code point at `start` ("" at the end of the code). */
const codePointAt = (code: string, start: number): string => {
  const codePoint = code.codePointAt(start);
  return codePoint === undefined ? "" : String.fromCodePoint(codePoint);
};

/** A quoted literal opening at `start`: the quotes in half width, the text between as written. */
function quotedPiece(code: string, start: number): Piece {
  const close = indexOfMark(code, '"', start + 1);
  if (close === -1) return { text: `"${code.slice(start + 1)}`, end: code.length };
  return { text: `"${code.slice(start + 1, close)}"`, end: close + 1 };
}

/** A bracket's content read: a currency bracket keeps its symbol as written, up to the locale's `-`. */
function bracketContent(content: string): string {
  const read = halfWidthAscii(content);
  if (!read.startsWith("$")) return read;
  const dash = read.indexOf("-");
  const symbolEnd = dash === -1 ? read.length : dash;
  return `$${content.slice(1, symbolEnd)}${read.slice(symbolEnd)}`;
}

/** A bracket opening at `start`, or the lone `[` when nothing closes it. */
function bracketPiece(code: string, start: number): Piece {
  const close = indexOfMark(code, "]", start + 1);
  if (close === -1) return { text: "[", end: start + 1 };
  return { text: `[${bracketContent(code.slice(start + 1, close))}]`, end: close + 1 };
}

/** The piece of the code that starts at `start`, read. */
function pieceAt(code: string, start: number): Piece {
  const mark = halfWidthAscii(code[start] ?? "");
  if (mark === '"') return quotedPiece(code, start);
  if (mark === "[") return bracketPiece(code, start);
  if (!MARKS_BEFORE_LITERAL.has(mark)) return { text: mark, end: start + 1 };
  const literal = codePointAt(code, start + 1);
  return { text: mark + literal, end: start + 1 + literal.length };
}

/** `code` with its code characters in half width and its literal text as written. */
export function halfWidthFormatCode(code: string): string {
  if (halfWidthAscii(code) === code) return code;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < code.length) {
    const piece = pieceAt(code, cursor.at);
    pieces.push(piece.text);
    cursor.at = piece.end;
  }
  return pieces.join("");
}
