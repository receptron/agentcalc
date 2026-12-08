/**
 * A range whose two ends both name one sheet (`Data!A1:Data!A3`, as Excel accepts it and as a resolved INDEX or
 * choosing call leaves it), written so every reader reads it: the sheet once, `Data!A1:A3`. Ends on two sheets are
 * left as written: what such a range answers is rangeOperands.ts's to say.
 */

import { sameSheetName } from "./sheetNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { NAME_CHARACTERS } from "./nameCharacters";

const SHEET = String.raw`'(?:[^']|'')+'|${UNQUOTED_SHEET_NAME}`;
const END = String.raw`\$?[A-Za-z]{1,3}\$?\d+|\$?[A-Za-z]{1,3}|\$?\d+`;
// A range continued by `:` on either side is part of a longer chain, read operand by operand (rangeOperands.ts).
const SHEET_AT_BOTH_ENDS = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$'!:])(${SHEET})!(${END}):(${SHEET})!(${END})(?![${NAME_CHARACTERS}$(!:])`, "gu");
// A quoted sheet name is matched first, so a `"` inside it (`'A"B'`) is not read as a string literal.
const QUOTED_NAME_OR_LITERAL = /'(?:[^']|'')*'|"(?:[^"]|"")*"?/g;

type EndKind = "cell" | "column" | "row";

function kindOf(end: string): EndKind {
  if (/\d$/.test(end)) return /[A-Za-z]/.test(end) ? "cell" : "row";
  return "column";
}

/** The sheet name as the workbook would read it: a quoted name without its quotes, a doubled quote as one. */
const unquoted = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);

/** What one matched range is written as: the sheet once, or as written for two sheets or ends of two kinds. */
function rewritten(whole: string, firstSheet: string, start: string, secondSheet: string, end: string): string {
  if (kindOf(start) !== kindOf(end) || !sameSheetName(unquoted(firstSheet), unquoted(secondSheet))) return whole;
  return `${firstSheet}!${start}:${end}`;
}

/** `formula` with each range whose two ends name one sheet written with the sheet once. Names are compared without
 *  case, as Excel compares them; string literals are left alone. `read` is the formula as read, its literals in
 *  Excel's form: the formula itself, or one in the evaluator's form with its literals blanked (evaluatorFormReading.ts). */
export function withSheetNamedOnceAtEnds(formula: string, read: string = formula): string {
  if (!formula.includes("!")) return formula;
  const outsideText = read.replace(QUOTED_NAME_OR_LITERAL, (piece) => (piece.startsWith('"') ? " ".repeat(piece.length) : piece));
  const pieces: string[] = [];
  const cursor = { at: 0 };
  [...outsideText.matchAll(SHEET_AT_BOTH_ENDS)].forEach((match) => {
    const [, firstSheet = "", start = "", secondSheet = "", end = ""] = match;
    const at = match.index ?? 0;
    const whole = formula.slice(at, at + match[0].length);
    pieces.push(formula.slice(cursor.at, at), rewritten(whole, firstSheet, start, secondSheet, end));
    cursor.at = at + whole.length;
  });
  pieces.push(formula.slice(cursor.at));
  return pieces.join("");
}

const R1C1_END = String.raw`R(?:\[-?\d+\]|\d+)?C(?:\[-?\d+\]|\d+)?|R(?:\[-?\d+\]|\d+)?|C(?:\[-?\d+\]|\d+)?`;
const R1C1_SHEET_AT_BOTH_ENDS = new RegExp(String.raw`^(${SHEET})!(${R1C1_END}):(${SHEET})!(${R1C1_END})$`, "iu");

/** R1C1 text that is one range naming one sheet at both ends (`Data!R1C1:Data!R2C1`), the sheet named once; any
 *  other text as written. INDIRECT's text in R1C1 style is read through it. */
export function withSheetNamedOnceInR1C1(text: string): string {
  const [, firstSheet = "", start = "", secondSheet = "", end = ""] = R1C1_SHEET_AT_BOTH_ENDS.exec(text) ?? [];
  if (firstSheet === "" || !sameSheetName(unquoted(firstSheet), unquoted(secondSheet))) return text;
  return `${firstSheet}!${start}:${end}`;
}
