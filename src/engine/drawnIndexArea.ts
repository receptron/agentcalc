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
import { INDEX_AREA_ARGUMENT, INDEX_MOST_ARGUMENTS, positionsDrawOnce, type CallSpan } from "./indexRangeEnds";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

// Readers of one argument that read it as a reference or its values, never as a callback or element by element twice.
const ONE_ARGUMENT_READERS = new Set(["SUM", "COUNTA", "COUNT", "SINGLE", "ROWS", "COLUMNS", "ROW", "COLUMN", "ISREF", "SHEET", "FORMULATEXT"]);
// TRIMRANGE's modes written as whole numbers, or left out; CELL's info type written as a word.
const PLAIN_MODE = /^\s*\d*\s*$/;
const INFO_TYPE = /^\s*"[A-Za-z]+"\s*$/;
const TRIMRANGE_MOST_ARGUMENTS = 3;
const CELL_ARGUMENTS = 2;
// An INDEX position written as a whole number or an array constant of them.
const PLAIN_POSITION = /^\s*(?:-?\d+|\{[\d\s,;-]*\})\s*$/;
// A cell reference a range ending at the INDEX starts from, or one it ends at.
const RANGE_START = /^\$?[A-Z]{1,3}\$?\d+:/i;
const RANGE_END = /:\$?[A-Z]{1,3}\$?\d+$/i;
const INDEX_OPEN = /^INDEX\(/i;
const INDEX_NAME_LENGTH = "INDEX".length;
// An argument left empty, whose value a number cannot stand for.
const EMPTY_ARGUMENT = /\(\s*,|,\s*[,)]/;

/** A formula with its literals blanked and where each bracket closes, so spans can be read in it. */
interface ScannedFormula {
  readonly text: string;
  readonly closes: readonly number[];
}

/** The spans of the arguments, without the spaces around each, of the call whose `(` is at `open` and whose `)` ends
 *  `span`; null when it does not close there. */
function argumentsOf(formula: ScannedFormula, open: number, span: CallSpan): CallSpan[] | null {
  if (formula.closes[open] !== span.end - 1) return null;
  const spans = argumentSpans(blankedLiterals(formula.text), open, formula.closes) ?? [];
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
  const start = span.start + (RANGE_START.exec(text.slice(span.start, span.end))?.[0].length ?? 0);
  const close = INDEX_OPEN.test(text.slice(start, span.end)) ? (closes[start + INDEX_NAME_LENGTH] ?? -1) : -1;
  if (close === -1 || close >= span.end) return null;
  const after = text.slice(close + 1, span.end);
  return after === "" || (start === span.start && RANGE_END.test(after) && after.lastIndexOf(":") === 0) ? { start, end: close + 1 } : null;
}

/** The span of the area of the INDEX call at `call`, when the call picks from a bounded reference or union written in
 *  it at plain positions and its area draws once among scalar functions (`positionsDrawOnce`), written with no text
 *  and no empty argument; null otherwise. */
function drawnAreaOf(formula: ScannedFormula, call: CallSpan): CallSpan | null {
  const args = argumentsOf(formula, call.start + INDEX_NAME_LENGTH, call);
  const [reference = "", row = "", column = "", area = ""] = args?.map(({ start, end }) => formula.text.slice(start, end)) ?? [];
  const pieces = unionPieces(reference);
  if (args?.length !== INDEX_MOST_ARGUMENTS || pieces === null || pieces.some((piece) => referenceBounds(piece) === null)) return null;
  if (![row, column].every((position) => PLAIN_POSITION.test(position))) return null;
  if (area.includes('"') || EMPTY_ARGUMENT.test(area) || !positionsDrawOnce([area])) return null;
  return args[INDEX_AREA_ARGUMENT] ?? null;
}

/** The span of the drawn area of the one INDEX call `formula` (a cell's formula without its `=`) reads through
 *  permitted readers alone, naming no sheet; null for any other formula, which is calculated as written. */
export function drawnIndexArea(formula: string): CallSpan | null {
  if (formula.includes("!")) return null;
  const scanned: ScannedFormula = { text: formula, closes: scanBrackets(blankedLiterals(formula)).closes };
  const descend = (span: CallSpan): CallSpan | null => {
    const call = indexCallIn(scanned, span);
    if (call !== null) return drawnAreaOf(scanned, call);
    const read = readArgument(scanned, span);
    return read === null ? null : descend(read);
  };
  return descend(trimmedSpan(formula, { start: 0, end: formula.length }));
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
