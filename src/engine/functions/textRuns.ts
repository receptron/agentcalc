/**
 * The texts CONCAT and TEXTJOIN join, a range reaching past the sheet kept as runs: the texts of its
 * cells inside the sheet, and counts of the blank cells between and after them, each of which is "".
 * A range written over most of the sheet (`B1:XFD1048576`) has billions of blank cells, which add
 * nothing to CONCAT or to a TEXTJOIN that ignores empty texts, and add a delimiter each to one that
 * keeps them: then the joined text is past the cap, so it is refused without being built. Pure.
 */
import type { SparseCells } from "../sparseCells";
import type { CellValue } from "../types";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { MAX_TEXT_LENGTH, REFUSED_PAST_CAP } from "../textLengthCap";
import type { Read } from "./table-args";
import { joinedText } from "./text-delimiters-math";

/** Texts in reading order, or a count of blank cells, each read as "". */
export type TextRun = { texts: readonly Read<string>[] } | { blanks: number };

const isBlankRun = (run: TextRun): run is { blanks: number } => "blanks" in run;

/** Each kept cell's text at its place, the places between and after them as blank runs. */
export function sparseTextRuns(cells: SparseCells, asText: (value: CellValue) => Read<string>): TextRun[] {
  const runs: TextRun[] = [];
  const nextPlace = cells.places.reduce((expected, place, index) => {
    if (place > expected) runs.push({ blanks: place - expected });
    runs.push({ texts: [asText(cells.values[index] ?? "")] });
    return place + 1;
  }, 0);
  if (cells.size > nextPlace) runs.push({ blanks: cells.size - nextPlace });
  return runs;
}

const keptTexts = (runs: readonly TextRun[]): Read<string>[] => runs.flatMap((run) => (isBlankRun(run) ? [] : run.texts));

/** The first error among the runs' texts, in reading order; a blank cell is never one. */
export const firstRunError = (runs: readonly TextRun[]): SpreadsheetError | undefined =>
  keptTexts(runs).find((text): text is SpreadsheetError => isSpreadsheetErrorValue(text));

const keptStrings = (runs: readonly TextRun[]): string[] => keptTexts(runs).filter((text): text is string => typeof text === "string");

/** Every text of the runs, a blank cell as "". */
const everyText = (runs: readonly TextRun[]): string[] =>
  runs.flatMap((run) => (isBlankRun(run) ? Array.from({ length: run.blanks }, () => "") : keptStrings([run])));

const pieceCount = (runs: readonly TextRun[]): number => runs.reduce((count, run) => count + (isBlankRun(run) ? run.blanks : run.texts.length), 0);

/** The length of `joins` delimiters taken in turn from `delimiters`. */
function delimitersLength(delimiters: readonly string[], joins: number): number {
  const lengths = delimiters.map((delimiter) => delimiter.length);
  const cycle = lengths.reduce((total, length) => total + length, 0);
  const rest = lengths.slice(0, joins % Math.max(1, lengths.length)).reduce((total, length) => total + length, 0);
  return Math.floor(joins / Math.max(1, lengths.length)) * cycle + rest;
}

/** CONCAT of runs with no error: the kept texts joined, as a blank cell adds "". */
export const concatenatedRuns = (runs: readonly TextRun[]): string => keptStrings(runs).join("");

/** TEXTJOIN of runs with no error. Ignoring empty texts, or joining with empty delimiters only, a blank
 *  cell adds nothing; otherwise each piece after the first adds a delimiter, and a join past the cap is
 *  refused before its texts are listed. */
export function joinedRuns(delimiters: readonly string[], ignoreEmpty: boolean, runs: readonly TextRun[]): string | SpreadsheetError {
  if (ignoreEmpty || delimiters.every((delimiter) => delimiter === "")) return joinedText([...delimiters], ignoreEmpty, keptStrings(runs));
  const textLength = keptStrings(runs).reduce((total, text) => total + text.length, 0);
  const joins = Math.max(pieceCount(runs) - 1, 0);
  if (textLength + delimitersLength(delimiters, joins) > MAX_TEXT_LENGTH) return REFUSED_PAST_CAP.TEXTJOIN;
  return joinedText([...delimiters], false, everyText(runs));
}
