/**
 * Excel's unary `+` is an identity: it does not read its operand as a number, so `=+"abc"` is the
 * text and `=+TRUE` the logical. Arithmetic over text read it as a number, making `=+"abc"` #VALUE!.
 */

import { endOfStringLiteral } from "./expressionText";

// What may stand before a sign that makes it unary: an operator, an opening bracket or separator.
const BEFORE_UNARY = new Set(["", "(", ",", ";", "{", "=", "<", ">", "&", "+", "-", "*", "/", "^"]);

interface Scan {
  at: number;
  lastSignificant: string;
  pieces: string[];
}

/** Reads the token at `scan.at` (a whole string literal or quoted name, else one character), keeping it
 *  unless it is a unary `+`. */
function step(formula: string, scan: Scan): void {
  const char = formula[scan.at] ?? "";
  const end = char === '"' || char === "'" ? endOfStringLiteral(formula, scan.at) : scan.at + 1;
  const isUnaryPlus = char === "+" && BEFORE_UNARY.has(scan.lastSignificant);
  const piece = formula.slice(scan.at, end);
  scan.at = end;
  if (isUnaryPlus) return;
  scan.pieces.push(piece);
  if (piece.trim() !== "") scan.lastSignificant = piece.trimEnd().at(-1) ?? "";
}

/** `formula` (without its `=`) with every unary `+` outside a string literal or quoted name removed. */
export function withoutUnaryPlus(formula: string): string {
  if (!formula.includes("+")) return formula;
  const scan: Scan = { at: 0, lastSignificant: "", pieces: [] };
  while (scan.at < formula.length) step(formula, scan);
  return scan.pieces.join("");
}
