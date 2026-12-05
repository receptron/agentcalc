/**
 * Google Sheets' SPLIT, JOIN and REGEXMATCH over values already read.
 */

import { CALC_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { allMatches } from "./text-delimiters-math";

// A piece Sheets would read as a number when typed: digits with an optional sign, point and exponent.
const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export interface SplitChoice {
  splitByEach: boolean;
  removeEmpty: boolean;
}

/** A piece as a cell: the number it spells (spaces around it allowed, as Sheets reads typed input), else the text. */
export function pieceValue(piece: string): CellValue {
  const trimmed = piece.trim();
  return PLAIN_NUMBER.test(trimmed) ? Number(trimmed) : piece;
}

/** SPLIT: one row of pieces. An empty delimiter is #VALUE!; nothing left after empty pieces are dropped is #CALC!. */
export function splitPieces(text: string, delimiter: string, choice: SplitChoice): CellValue[][] | SpreadsheetError {
  if (delimiter === "") return VALUE_ERROR;
  const needles = choice.splitByEach ? [...new Set(Array.from(delimiter))] : [delimiter];
  const matches = allMatches(text, needles);
  const starts = [0, ...matches.map((match) => match.end)];
  const ends = [...matches.map((match) => match.start), text.length];
  const cut = starts.map((start, index) => text.slice(start, ends[index]));
  const kept = choice.removeEmpty ? cut.filter((piece) => piece !== "") : cut;
  return kept.length === 0 ? CALC_ERROR : [kept.map(pieceValue)];
}

/** JOIN takes one-dimensional arrays only: a single row or a single column. */
export const isOneDimensional = (table: CellArray): boolean => table.length <= 1 || table.every((row) => row.length <= 1);

/** JOIN: the texts joined by the delimiter, or the first error among them. */
export function joinedTexts(delimiter: string, texts: (string | SpreadsheetError)[]): string | SpreadsheetError {
  const failed = texts.find((text): text is SpreadsheetError => isSpreadsheetErrorValue(text));
  return failed ?? texts.join(delimiter);
}
