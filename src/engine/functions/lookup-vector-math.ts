/**
 * LOOKUP, as Microsoft's page describes it: the vector form searches one row or column and answers
 * from another at the same position; the array form searches the first row of a wide table or the
 * first column of any other, and answers from its last row or column. Pure: cells in, a cell out.
 */

import type { CellValue } from "../types";
import { NA_ERROR } from "../spreadsheet-errors";
import { BLANK_ELEMENT } from "../blankElement";
import { approximateMatchIndex, type LookupCell } from "./lookup-math";

/** The cells LOOKUP searches and answers from, in order. */
export interface LookupVectors {
  searched: LookupCell[];
  answers: LookupCell[];
}

/** A one-row or one-column grid's cells in order; any other grid's cells row by row. */
export const vectorCells = (grid: LookupCell[][]): LookupCell[] => grid.flat();

/** The array form: a table wider than tall is searched along its first row and answers from its
 *  last row; any other along its first column, answering from its last column. */
export function arrayFormVectors(grid: LookupCell[][]): LookupVectors {
  const columns = grid[0]?.length ?? 0;
  if (columns > grid.length) return { searched: grid[0] ?? [], answers: grid.at(-1) ?? [] };
  return { searched: grid.map((row) => row[0] ?? ""), answers: grid.map((row) => row.at(-1) ?? "") };
}

/** The answer at the position the approximate search finds, passing over errors, blank cells and
 *  values of another kind (what makes `LOOKUP(2,1/(condition),results)` find the last match); a
 *  blank answer cell is a blank element (blankElement.ts); #N/A when nothing is found, or when the answers end before that position. */
export function lookupAnswer(target: CellValue, { searched, answers }: LookupVectors): CellValue {
  const index = approximateMatchIndex(searched, target, 1);
  const answer = index === -1 ? undefined : answers[index];
  if (answer === undefined) return NA_ERROR;
  return answer ?? BLANK_ELEMENT;
}
