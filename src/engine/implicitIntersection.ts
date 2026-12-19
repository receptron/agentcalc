/**
 * Excel's implicit intersection operator: `@A1:A5` is the one cell of A1:A5 on the formula's row (a
 * column range) or in its column (a row range), and #VALUE! when the formula's cell lines up with no
 * such cell. Pure: a formula as written in a cell, and where that cell is, in; the formula with each
 * `@` of a reference written as the cell it picks, and each `@` of anything else as a SINGLE call, out.
 * SINGLE(reference) written out is read the same way. Literals and quoted sheet names are skipped.
 */

import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "./cellArray";
import { parseRangeBounds } from "./formulaRefs";
import { columnToIndex, indexToColumn } from "./parser";
import type { CellCoordinates } from "./cellCoordinates";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { NAME_CHARACTERS, NAME_SOURCE } from "./nameCharacters";
import { codeUnits } from "./codeUnits";
import { characterBefore } from "./nameCharacters";

/** A rectangle by its first and last row (1-based) and column (0-based). */
export interface Rectangle {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

const SHEET_PREFIX = String.raw`(?:'(?:[^']|'')+'|${UNQUOTED_SHEET_NAME})!`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const BODY = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`;
// A reference at the start of the text, not glued to more of a name, a call or a range.
const REFERENCE_AT = new RegExp(String.raw`^(${SHEET_PREFIX})?(${BODY})(?![${NAME_CHARACTERS}(!:$])`, "u");
const NAME_AT = new RegExp(`^${NAME_SOURCE}`, "u");
const SCALAR_AT = /^(?:"(?:[^"]|"")*"|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)/;
const SINGLE_CALL_AT = /^SINGLE\s*\(/i;
const WHOLE_COLUMNS = /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})$/;
const WHOLE_ROWS = /^\$?(\d+):\$?(\d+)$/;
const NAME_CHARACTER = new RegExp(`[${NAME_CHARACTERS}$]`, "u");
const VALUE_ERROR_TEXT = "#VALUE!";

/** The line of a span a formula's own line picks: the span's only line, or its own line inside it, or none. */
function lineInSpan(start: number, end: number, own: number | undefined): number | null {
  if (start === end) return start;
  return own !== undefined && own >= start && own <= end ? own : null;
}

/** The cell of `area` a formula at `cell` (0-based) picks: the one on its row and in its column, either
 *  taken as the area's own when the area is one row or one column wide; null when it lines up with none. */
export function intersectionCell(area: Rectangle, cell: CellCoordinates | undefined): { row: number; col: number } | null {
  const row = lineInSpan(area.startRow, area.endRow, cell === undefined ? undefined : cell.row + 1);
  const col = lineInSpan(area.startCol, area.endCol, cell?.col);
  return row === null || col === null ? null : { row, col };
}

/** The rectangle a reference body names (`A1`, `A1:B5`, `A:B`, `2:3`), whole columns and rows reaching the sheet's edges. */
function rectangleOf(body: string): Rectangle | null {
  const [, firstColumn = "", lastColumn = ""] = WHOLE_COLUMNS.exec(body) ?? [];
  if (firstColumn !== "") {
    const [startCol, endCol] = [firstColumn, lastColumn].map((letters) => columnToIndex(letters.toUpperCase())).toSorted((a, b) => a - b);
    return { startRow: 1, endRow: MAX_TABLE_ROWS, startCol: startCol ?? 0, endCol: endCol ?? 0 };
  }
  const [, firstRow = "", lastRow = ""] = WHOLE_ROWS.exec(body) ?? [];
  if (firstRow !== "") {
    const [startRow, endRow] = [Number(firstRow), Number(lastRow)].toSorted((a, b) => a - b);
    return { startRow: startRow ?? 1, endRow: endRow ?? 1, startCol: 0, endCol: MAX_TABLE_COLUMNS - 1 };
  }
  return parseRangeBounds(body.includes(":") ? body : `${body}:${body}`);
}

/** The text a reference is intersected to: the cell it picks, its sheet kept, or #VALUE!. */
function intersectedText(prefix: string, body: string, cell: CellCoordinates | undefined): string {
  const area = rectangleOf(body);
  const picked = area ? intersectionCell(area, cell) : null;
  return picked ? `${prefix}${indexToColumn(picked.col)}${picked.row}` : VALUE_ERROR_TEXT;
}

/** `text` with the inside of each Excel literal and quoted sheet name blanked to `_`, the length kept. */
function blankedExcelLiterals(text: string): string {
  const state = { quote: "" };
  return codeUnits(text)
    .map((char) => {
      const inside = state.quote !== "";
      if (char === state.quote) state.quote = "";
      else if (!inside && (char === '"' || char === "'")) state.quote = char;
      return inside && state.quote !== "" ? "_" : char;
    })
    .join("");
}

/** Index just past the `)` that closes the bracket opening at `open` in blanked text, or the text's end. */
function pastClosingBracket(blanked: string, open: number): number {
  const depth = { value: 0 };
  const close = codeUnits(blanked.slice(open)).findIndex((char) => {
    depth.value += char === "(" ? 1 : char === ")" ? -1 : 0;
    return depth.value === 0;
  });
  return close === -1 ? blanked.length : open + close + 1;
}

/** One operand read from `at`: how far it reaches, and what it is written as. */
interface Rewritten {
  end: number;
  text: string;
}

/** The reference standing alone in `text`, perhaps in brackets, as its sheet prefix and body; null for anything else. */
function loneReference(text: string): { prefix: string; body: string } | null {
  const inner = text
    .trim()
    .replace(/^\((.*)\)$/s, "$1")
    .trim();
  const match = REFERENCE_AT.exec(inner);
  return match && match[0].length === inner.length ? { prefix: match[1] ?? "", body: match[2] ?? "" } : null;
}

/** The operand of an `@` written at `at - 1`: a sign before it kept in front (picking one value and negating
 *  commute), an array constant as a SINGLE call, anything else as `plainOperandAt` reads it. */
function operandOfAt(formula: string, blanked: string, at: number, cell: CellCoordinates | undefined): Rewritten | null {
  const sign = /^[+-]+/.exec(formula.slice(at))?.[0] ?? "";
  if (sign !== "") {
    const signed = operandOfAt(formula, blanked, at + sign.length, cell);
    return signed && { end: signed.end, text: `${sign}${signed.text}` };
  }
  if (blanked[at] !== "{") return plainOperandAt(formula, blanked, at, cell);
  const close = blanked.indexOf("}", at);
  const end = close === -1 ? formula.length : close + 1;
  return { end, text: `SINGLE(${formula.slice(at, end)})` };
}

/** An operand that is neither signed nor an array constant, as the cell it picks or a SINGLE call; null for one it cannot read. */
function plainOperandAt(formula: string, blanked: string, at: number, cell: CellCoordinates | undefined): Rewritten | null {
  const rest = formula.slice(at);
  const reference = REFERENCE_AT.exec(rest);
  if (reference) return { end: at + reference[0].length, text: intersectedText(reference[1] ?? "", reference[2] ?? "", cell) };
  const scalar = SCALAR_AT.exec(rest);
  if (scalar) return { end: at + scalar[0].length, text: scalar[0] };
  const name = NAME_AT.exec(rest)?.[0] ?? "";
  const open = at + name.length;
  if (blanked[open] !== "(") return name === "" ? null : { end: open, text: `SINGLE(${name})` };
  const end = pastClosingBracket(blanked, open);
  const written = formula.slice(at, end);
  const lone = name === "" ? loneReference(written) : null;
  return { end, text: lone ? intersectedText(lone.prefix, lone.body, cell) : `SINGLE(${withIntersectionsResolved(written, cell)})` };
}

/** A SINGLE call starting at `at` whose argument is a lone reference, as the cell it picks; null otherwise. */
function singleCallAt(formula: string, blanked: string, at: number, cell: CellCoordinates | undefined): Rewritten | null {
  const opening = SINGLE_CALL_AT.exec(blanked.slice(at));
  if (!opening || NAME_CHARACTER.test(characterBefore(blanked, at))) return null;
  const open = at + opening[0].length - 1;
  const end = pastClosingBracket(blanked, open);
  const lone = loneReference(formula.slice(open + 1, end - 1));
  return lone && blanked[end - 1] === ")" ? { end, text: intersectedText(lone.prefix, lone.body, cell) } : null;
}

/** What is written from `at`: an `@` with its operand, a SINGLE of a reference, or null for neither. */
function rewrittenAt(formula: string, blanked: string, at: number, cell: CellCoordinates | undefined): Rewritten | null {
  if (blanked[at] !== "@") return singleCallAt(formula, blanked, at, cell);
  const operandStart = at + (formula.slice(at).match(/^@+\s*/)?.[0].length ?? 1);
  const operand = operandOfAt(formula, blanked, operandStart, cell);
  // A spilled range reference (`@A1#`) is intersected as the range it names, when it is calculated.
  if (operand === null || blanked[operand.end] !== "#") return operand;
  return { end: operand.end + 1, text: `SINGLE(${formula.slice(operandStart, operand.end + 1)})` };
}

/** `formula`, as written in the cell at `cell`, with each `@` and each SINGLE of a reference read as the
 *  one cell it picks, and each `@` of anything else as a SINGLE call. A formula with neither is answered as it is. */
export function withIntersectionsResolved(formula: string, cell: CellCoordinates | undefined): string {
  if (!formula.includes("@") && !/SINGLE/i.test(formula)) return formula;
  const blanked = blankedExcelLiterals(formula);
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const rewritten = rewrittenAt(formula, blanked, cursor.at, cell);
    pieces.push(rewritten?.text ?? formula.charAt(cursor.at));
    cursor.at = rewritten?.end ?? cursor.at + 1;
  }
  return pieces.join("");
}
