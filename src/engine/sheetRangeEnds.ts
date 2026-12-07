/**
 * A range whose two ends both name a sheet (`Data!A1:Data!A3`, as Excel accepts it and as a resolved INDEX or
 * choosing call leaves it), written so every reader reads it: the sheet once, `Data!A1:A3`.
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

const REF_ERROR = "#REF!";

type EndKind = "cell" | "column" | "row";

function kindOf(end: string): EndKind {
  if (/\d$/.test(end)) return /[A-Za-z]/.test(end) ? "cell" : "row";
  return "column";
}

/** The sheet name as the workbook would read it: a quoted name without its quotes, a doubled quote as one. */
const unquoted = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);

/** What one matched range is written as: the sheet once, `#REF!` for two sheets, or as written for ends of two kinds. */
function rewritten(whole: string, firstSheet: string, start: string, secondSheet: string, end: string): string {
  if (kindOf(start) !== kindOf(end)) return whole;
  if (!sameSheetName(unquoted(firstSheet), unquoted(secondSheet))) return REF_ERROR;
  return `${firstSheet}!${start}:${end}`;
}

/** `formula` with each range whose two ends name a sheet written with the sheet once, or `#REF!` where the two
 *  ends name different sheets. Names are compared without case, as Excel compares them; string literals are left alone. */
export function withSheetNamedOnceAtEnds(formula: string): string {
  if (!formula.includes("!")) return formula;
  const outsideText = formula.replace(QUOTED_NAME_OR_LITERAL, (piece) => (piece.startsWith('"') ? " ".repeat(piece.length) : piece));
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

/** R1C1 text that is one range naming a sheet at both ends (`Data!R1C1:Data!R2C1`), the sheet named once;
 *  `#REF!` for two sheets; any other text as written. INDIRECT's text in R1C1 style is read through it. */
export function withSheetNamedOnceInR1C1(text: string): string {
  const [, firstSheet = "", start = "", secondSheet = "", end = ""] = R1C1_SHEET_AT_BOTH_ENDS.exec(text) ?? [];
  if (firstSheet === "") return text;
  return sameSheetName(unquoted(firstSheet), unquoted(secondSheet)) ? `${firstSheet}!${start}:${end}` : REF_ERROR;
}
