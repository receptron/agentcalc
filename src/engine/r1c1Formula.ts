/**
 * A formula written in R1C1 notation, as Google Sheets puts one on the clipboard, rewritten in A1 notation for the cell
 * it lands on, by Excel's R1C1 grammar: `R2C3` absolute, `R[-1]C[2]` relative, a bare `R` or `C` the current row or
 * column, `R2` / `C[1]` whole rows and columns. Quoted text and sheet names are never read; a sheet prefix is kept. A
 * relative reference landing off the grid is `#REF!`, as a copied formula's is. Pure.
 */

import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import { matchAt, NUMBER, QUOTED, WORD } from "./formulaTokens";
import { NAME_CHARACTERS } from "./nameCharacters";
import { indexToColumn } from "./parser";

/** A 0-based cell the formula stands in. */
export interface FormulaCell {
  row: number;
  col: number;
}

/** One axis of an R1C1 end: an offset from the formula's cell, or an absolute 1-based number. */
interface AxisPart {
  relative: boolean;
  value: number;
}

/** One end of a reference: a cell has both parts, a whole row or column one. */
interface R1C1End {
  row?: AxisPart;
  col?: AxisPart;
  length: number;
}

const END = /R(?:\[(-?\d+)\]|(\d+))?(?:C(?:\[(-?\d+)\]|(\d+))?)?|C(?:\[(-?\d+)\]|(\d+))?/iy;
// Sticky with `u`, so a letter past the Basic Multilingual Plane (`𠮷`) is read whole, not as half a surrogate pair.
const NAME_CHARACTER = new RegExp(`[${NAME_CHARACTERS}\\\\$]`, "uy");
const REF_ERROR = "#REF!";
const BRACKET_DEPTH: Readonly<Record<string, number>> = { "[": 1, "]": -1 };
const OFF_GRID = "off grid";

/** The match of `pattern` (sticky) at `start`, its groups included. */
function groupsAt(pattern: RegExp, text: string, start: number): RegExpExecArray | null {
  pattern.lastIndex = start;
  return pattern.exec(text);
}

const axisPart = (relative: string | undefined, absolute: string | undefined, written: boolean): AxisPart | undefined => {
  if (relative !== undefined) return { relative: true, value: Number(relative) };
  if (absolute !== undefined) return { relative: false, value: Number(absolute) };
  return written ? { relative: true, value: 0 } : undefined;
};

/** The R1C1 end at `start`, read whole: none when the word goes on past it, or names a sheet (`R1C1!A1`). */
function endAt(text: string, start: number): R1C1End | null {
  const match = groupsAt(END, text, start);
  if (match === null || match[0] === "") return null;
  const end = start + match[0].length;
  if (matchAt(NAME_CHARACTER, text, end) !== undefined || text[end] === "!") return null;
  const [written, rowOffset, rowNumber, colOffset, colNumber, onlyColOffset, onlyColNumber] = match;
  const hasRow = /^R/i.test(written);
  const hasCol = /C/i.test(written);
  const row = axisPart(rowOffset, rowNumber, hasRow);
  const col = hasRow ? axisPart(colOffset, colNumber, hasCol) : axisPart(onlyColOffset, onlyColNumber, true);
  return { ...(row && { row }), ...(col && { col }), length: written.length };
}

/** The 0-based index an axis part names from `home`: OFF_GRID for a relative one landing past the edge, null for an
 *  absolute one no reference writes. */
function axisIndex(part: AxisPart, home: number, axisLength: number): number | null | typeof OFF_GRID {
  const index = part.relative ? home + part.value : part.value - 1;
  if (index >= 0 && index < axisLength) return index;
  return part.relative ? OFF_GRID : null;
}

const dollar = (part: AxisPart): string => (part.relative ? "" : "$");

/** An end as A1 text (`B$2`, `$3`, `C`), OFF_GRID, or null for one no reference writes. */
function a1End(end: R1C1End, home: FormulaCell): string | null | typeof OFF_GRID {
  const row = end.row && axisIndex(end.row, home.row, EXCEL_ROWS);
  const col = end.col && axisIndex(end.col, home.col, EXCEL_COLUMNS);
  if (row === null || col === null) return null;
  if (row === OFF_GRID || col === OFF_GRID) return OFF_GRID;
  const colText = end.col && col !== undefined ? `${dollar(end.col)}${indexToColumn(col)}` : "";
  const rowText = end.row && row !== undefined ? `${dollar(end.row)}${row + 1}` : "";
  return `${colText}${rowText}`;
}

const kindOf = (end: R1C1End): string => `${end.row ? "R" : ""}${end.col ? "C" : ""}`;

/** The length of a sheet name at `start`, quoted or bare; 0 when none is there. */
const sheetNameLength = (text: string, start: number): number => matchAt(QUOTED[text[start] ?? ""] ?? WORD, text, start)?.length ?? 0;

/** The length of a sheet prefix at `start` (`Data!`, `'My data'!`, `Jan:Mar!`), 0 when none is there. A word that reads
 *  as an R1C1 end opens no 3-D span (`R2C2:Q!` is a range's end, then `Q!`), as Excel quotes a sheet named so. */
function sheetPrefixLength(text: string, start: number): number {
  const first = sheetNameLength(text, start);
  const opensSpan = first > 0 && text[start + first] === ":" && endAt(text, start) === null;
  const last = opensSpan ? sheetNameLength(text, start + first + 1) : 0;
  const names = last > 0 ? first + 1 + last : first;
  return names > 0 && text[start + names] === "!" ? names + 1 : 0;
}

/** The second end of a range: past `:` and any sheet prefix of its own, an end of the first's kind. */
interface PairedEnd {
  end: R1C1End;
  prefix: string;
}

function pairedEnd(text: string, first: R1C1End, start: number): PairedEnd | null {
  const after = start + first.length + 1;
  if (text[after - 1] !== ":") return null;
  // What reads as a prefix may be the next range's start (`R1:R2:'Q1'!A1`): an end without it is tried too.
  const candidates = [sheetPrefixLength(text, after), 0].map((prefixLength) => ({ prefixLength, end: endAt(text, after + prefixLength) }));
  const found = candidates.find(({ end }) => end !== null && kindOf(end) === kindOf(first));
  return found?.end ? { end: found.end, prefix: text.slice(after, after + found.prefixLength) } : null;
}

/** A reference's A1 text from its ends: a lone whole row or column spans itself (`R2` is `$2:$2`). */
function a1Reference(first: R1C1End, second: PairedEnd | null, home: FormulaCell): string | null {
  const texts = [first, second?.end ?? first].map((end) => a1End(end, home));
  if (texts.includes(null)) return null;
  if (texts.includes(OFF_GRID)) return REF_ERROR;
  const [start = "", end = ""] = texts;
  const isCell = first.row !== undefined && first.col !== undefined;
  return isCell && second === null ? start : `${start}:${second?.prefix ?? ""}${end}`;
}

/** Where a bracketed run from `start` ends, nested brackets counted; the text's end when none closes it. */
function bracketsEnd(text: string, start: number): number {
  let depth = 0;
  for (let at = start; at < text.length; at += 1) {
    depth += BRACKET_DEPTH[text[at] ?? ""] ?? 0;
    if (depth === 0) return at + 1;
  }
  return text.length;
}

/** The length of the run at `start` copied as written: quoted text or sheet name, brackets, a word, a number, or one character. */
function copiedLength(text: string, start: number): number {
  const char = text[start] ?? "";
  const quoted = QUOTED[char];
  if (quoted !== undefined) return matchAt(quoted, text, start)?.length ?? text.length - start;
  if (char === "[") return bracketsEnd(text, start) - start;
  return (matchAt(WORD, text, start) ?? matchAt(NUMBER, text, start))?.length ?? 1;
}

/** The reference at `start` as A1 text and its R1C1 length, undefined when none starts there, null when it is none
 *  Excel writes. */
function referenceAt(text: string, start: number, home: FormulaCell): { a1: string; length: number } | null | undefined {
  const first = endAt(text, start);
  if (first === null) return undefined;
  const second = pairedEnd(text, first, start);
  const a1 = a1Reference(first, second, home);
  const secondLength = second ? 1 + second.prefix.length + second.end.length : 0;
  return a1 === null ? null : { a1, length: first.length + secondLength };
}

/** `formula` (R1C1 notation) in A1 notation for the cell `home`, or null when it writes a reference no cell can hold. */
export function r1c1FormulaToA1(formula: string, home: FormulaCell): string | null {
  const parts: string[] = [];
  for (let at = 0; at < formula.length;) {
    const reference = referenceAt(formula, at, home);
    if (reference === null) return null;
    const length = reference?.length ?? copiedLength(formula, at);
    parts.push(reference?.a1 ?? formula.slice(at, at + length));
    at += length;
  }
  return parts.join("");
}
