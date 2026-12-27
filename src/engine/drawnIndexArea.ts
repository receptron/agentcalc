/**
 * A cell formula reading one INDEX call, through readers of a reference or its values only, whose area is the one thing
 * in the formula that draws (`SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND())))))`): where that area
 * stands, so the cell can draw it once and be calculated as the same formula with the area written as the number drawn.
 * Each reader may read the INDEX again in its own scope, and every reading would draw anew. Pure.
 */

import { blankedLiterals } from "./percentOperator";
import { unionPieces } from "./referenceAreas";
import { referenceBounds } from "./referenceArithmetic";
import { argumentSpans, scanBrackets } from "./streamSeedSlot";
import { INDEX_AREA_ARGUMENT, INDEX_MOST_ARGUMENTS, type CallSpan } from "./indexRangeEnds";
import { callsOneDrawUnskipped, nestsShallowly } from "./drawnAreaGrammar";
import { isOnExcelGrid } from "./excelGrid";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

// Readers of one argument that read it as a reference or its values, never as a callback or element by element twice.
const ONE_ARGUMENT_READERS = new Set(["SUM", "COUNTA", "COUNT", "SINGLE", "ROWS", "COLUMNS", "ROW", "COLUMN", "ISREF", "SHEET", "FORMULATEXT"]);
// TRIMRANGE's modes written as whole numbers, or left out; CELL's info type written as a word.
const PLAIN_MODE = /^\s*\d*\s*$/;
const INFO_TYPE = /^\s*"[A-Za-z]+"\s*$/;
const TRIMRANGE_MOST_ARGUMENTS = 3;
const CELL_ARGUMENTS = 2;
// An INDEX position written as a whole number, or an array constant of them (`ARRAY_ROW` per row, rows kept even).
const WHOLE_NUMBER = /^\s*-?\d+\s*$/;
const ARRAY_ROW = /^\s*-?\d+(?:\s*,\s*-?\d+)*\s*$/;
// A cell reference a range ending at the INDEX starts from, or one it ends at.
const RANGE_START = /^(\$?[A-Z]{1,3}\$?\d+):/i;
const RANGE_END = /^:(\$?[A-Z]{1,3}\$?\d+)$/i;
const INDEX_OPEN = /^INDEX\(/i;
const INDEX_NAME_LENGTH = "INDEX".length;
/** A formula with its literals blanked and where each bracket closes, so spans can be read in it. */
interface ScannedFormula {
  readonly text: string;
  readonly blanked: string;
  readonly closes: readonly number[];
}

/** The spans of the arguments, without the spaces around each, of the call whose `(` is at `open` and whose `)` ends
 *  `span`; null when it does not close there. */
function argumentsOf(formula: ScannedFormula, open: number, span: CallSpan): CallSpan[] | null {
  if (formula.closes[open] !== span.end - 1 || formula.blanked[span.end - 1] !== ")") return null;
  const spans = argumentSpans(formula.blanked, open, formula.closes) ?? [];
  return spans.map(([start, end]) => trimmedSpan(formula.text, { start, end }));
}

/** The span of the argument of the call spanning all of `span` that the call reads as a reference, when the call is a
 *  permitted reader (`ONE_ARGUMENT_READERS`, TRIMRANGE with plain modes, CELL with an info type); null otherwise. */
function readArgument(formula: ScannedFormula, span: CallSpan): CallSpan | null {
  const called = /^([A-Z][A-Z.]*)\(/i.exec(formula.text.slice(span.start, span.end));
  if (!called) return null;
  const args = argumentsOf(formula, span.start + called[0].length - 1, span);
  const texts = args?.map(({ start, end }) => formula.text.slice(start, end)) ?? [];
  const at = args === null ? null : readPlace((called[1] ?? "").toUpperCase(), texts);
  return at === null ? null : (args?.[at] ?? null);
}

/** Which argument of the reader `name` given `args` is the one read as a reference, or null when it is no permitted reader. */
function readPlace(name: string, args: readonly string[]): number | null {
  if (ONE_ARGUMENT_READERS.has(name)) return args.length === 1 ? 0 : null;
  if (name === "TRIMRANGE") return args.length <= TRIMRANGE_MOST_ARGUMENTS && args.slice(1).every((mode) => PLAIN_MODE.test(mode)) ? 0 : null;
  if (name === "CELL") return args.length === CELL_ARGUMENTS && INFO_TYPE.test(args[0] ?? "") ? 1 : null;
  return null;
}

/** `span` without the spaces at either end of its text. */
function trimmedSpan(text: string, span: CallSpan): CallSpan {
  const piece = text.slice(span.start, span.end);
  const start = span.start + (piece.length - piece.trimStart().length);
  return { start, end: Math.max(start, span.end - (piece.length - piece.trimEnd().length)) };
}

/** The span of the INDEX call `span` holds alone or as one end of a range from a cell, or null. */
function indexCallIn({ text, closes }: ScannedFormula, span: CallSpan): CallSpan | null {
  const from = RANGE_START.exec(text.slice(span.start, span.end));
  if (from !== null && !isOnExcelGrid(from[1] ?? "")) return null;
  const start = span.start + (from?.[0].length ?? 0);
  const close = INDEX_OPEN.test(text.slice(start, span.end)) ? (closes[start + INDEX_NAME_LENGTH] ?? -1) : -1;
  if (close === -1 || close >= span.end || text[close] !== ")") return null;
  const after = text.slice(close + 1, span.end);
  const to = RANGE_END.exec(after);
  return after === "" || (start === span.start && to !== null && isOnExcelGrid(to[1] ?? "")) ? { start, end: close + 1 } : null;
}

/** The span of the area of the INDEX call at `call`, when the call picks from a bounded reference or union on the grid
 *  at plain positions and its area calls one draw no choice skips (`callsOneDrawUnskipped`); null otherwise. */
function drawnAreaOf(formula: ScannedFormula, call: CallSpan): CallSpan | null {
  const args = argumentsOf(formula, call.start + INDEX_NAME_LENGTH, call);
  const [reference = "", row = "", column = "", area = ""] = args?.map(({ start, end }) => formula.text.slice(start, end)) ?? [];
  const pieces = nestsShallowly(reference) && !/["']/.test(reference) ? unionPieces(reference) : null;
  if (args?.length !== INDEX_MOST_ARGUMENTS || pieces === null || !pieces.every(isBoundedOnGrid)) return null;
  return [row, column].every(isPlainPosition) && callsOneDrawUnskipped(area) ? (args[INDEX_AREA_ARGUMENT] ?? null) : null;
}

/** Whether `piece` is a bounded reference whose every corner lies on Excel's grid. */
const isBoundedOnGrid = (piece: string): boolean => referenceBounds(piece) !== null && piece.split(":").every((corner) => isOnExcelGrid(corner.trim()));

/** Whether `position` is a whole number, or an array constant of whole numbers with as many in every row. */
function isPlainPosition(position: string): boolean {
  const inner = /^\s*\{(.*)\}\s*$/.exec(position)?.[1];
  if (inner === undefined) return WHOLE_NUMBER.test(position);
  const rows = inner.split(";");
  const width = rows[0]?.split(",").length;
  return rows.every((row) => ARRAY_ROW.test(row) && row.split(",").length === width);
}

/** The span of the drawn area of the one INDEX call `formula` (a cell's formula without its `=`) reads through
 *  permitted readers alone, naming no sheet; null for any other formula, which is calculated as written. */
export function drawnIndexArea(formula: string): CallSpan | null {
  if (formula.includes("!")) return null;
  const blanked = blankedLiterals(formula);
  const scanned: ScannedFormula = { text: formula, blanked, closes: scanBrackets(blanked).closes };
  return areaThroughReaders(scanned, trimmedSpan(formula, { start: 0, end: formula.length }));
}

/** The drawn area of the INDEX call `span` reads through permitted readers, followed in a loop so depth costs no stack. */
function areaThroughReaders(scanned: ScannedFormula, span: CallSpan): CallSpan | null {
  let current: CallSpan | null = span;
  while (current !== null) {
    const call = indexCallIn(scanned, current);
    if (call !== null) return drawnAreaOf(scanned, call);
    current = readArgument(scanned, current);
  }
  return null;
}

// A number as a cell writes one plainly, which bracketing would make read as an area written otherwise.
const PLAIN_NUMBER = /^\d+(?:\.\d+)?$/;

/** `value` written as a number literal, bracketed where a sign or an exponent would otherwise join what is around it. */
const plainNumber = (value: number): string => (PLAIN_NUMBER.test(String(value)) ? String(value) : `(${String(value)})`);

/** `value`, an area drawn, written as a literal the formula reads alike: a number, a logical or an error; null for
 *  any other value. */
export function decidedLiteral(value: FormulaValue): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? plainNumber(value) : null;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return isSpreadsheetErrorValue(value) ? value.code : null;
}

/** `formula` with its drawn INDEX area (`drawnIndexArea`) written as the literal `evaluate` answers for it, evaluated
 *  once; `formula` itself when it has none or the area answers what no literal stands for. */
export function withDrawnIndexAreaDecided(formula: string, evaluate: (area: string) => FormulaValue): string {
  const span = drawnIndexArea(formula);
  if (span === null) return formula;
  const literal = decidedLiteral(evaluate(formula.slice(span.start, span.end)));
  return literal === null ? formula : `${formula.slice(0, span.start)}${literal}${formula.slice(span.end)}`;
}
