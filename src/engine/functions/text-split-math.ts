/**
 * TEXTSPLIT over text already read: rows split first, then each row into columns.
 */

import { CALC_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { allMatches } from "./text-delimiters-math";

export interface SplitRule {
  columnDelimiters: string[];
  rowDelimiters: string[];
  ignoreEmpty: boolean;
  ignoreCase: boolean;
  padWith: CellValue;
}

/** `text` in lower case, a character whose lower case is longer (`İ`) kept as written, so that a
 *  position in the folded text is the same position in the original. */
const foldedKeepingLength = (text: string): string =>
  Array.from(text, (character) => {
    const lower = character.toLowerCase();
    return lower.length === character.length ? lower : character;
  }).join("");

/** `text` cut at every match of `delimiters` (none: the text whole), the empty pieces dropped when asked. */
function pieces(text: string, delimiters: string[], rule: SplitRule): string[] {
  const fold = (value: string): string => (rule.ignoreCase ? foldedKeepingLength(value) : value);
  const needles = delimiters.filter((delimiter) => delimiter !== "").map(fold);
  const matches = needles.length === 0 ? [] : allMatches(fold(text), needles);
  const starts = [0, ...matches.map((match) => match.end)];
  const ends = [...matches.map((match) => match.start), text.length];
  const cut = starts.map((start, index) => text.slice(start, ends[index]));
  return rule.ignoreEmpty ? cut.filter((piece) => piece !== "") : cut;
}

/** TEXTSPLIT: the table of pieces, short rows padded; #VALUE! with no delimiter to split at, #CALC! when nothing is left. */
export function splitText(text: string, rule: SplitRule): CellValue[][] | SpreadsheetError {
  const hasDelimiter = [...rule.columnDelimiters, ...rule.rowDelimiters].some((delimiter) => delimiter !== "");
  if (!hasDelimiter) return VALUE_ERROR;
  const rows = pieces(text, rule.rowDelimiters, rule).map((row) => pieces(row, rule.columnDelimiters, rule));
  const kept = rows.filter((row) => row.length > 0);
  const width = Math.max(0, ...kept.map((row) => row.length));
  if (width === 0) return CALC_ERROR;
  return kept.map((row) => Array.from({ length: width }, (_, column): CellValue => row[column] ?? rule.padWith));
}
