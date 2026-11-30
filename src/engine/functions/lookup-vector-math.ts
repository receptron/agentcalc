/**
 * LOOKUP, as Microsoft's page describes it: the vector form searches one row or column and answers
 * from another at the same position; the array form searches the first row of a wide table or the
 * first column of any other, and answers from its last row or column. Pure: cells in, a cell out.
 */

import type { CellValue } from "../types";
import { NA_ERROR } from "../spreadsheet-errors";
import { approximateMatchIndex } from "./lookup-math";

/** The cells LOOKUP searches and answers from, in order. */
export interface LookupVectors {
  searched: CellValue[];
  answers: CellValue[];
}

/** A one-row or one-column grid's cells in order; any other grid's cells row by row. */
export const vectorCells = (grid: CellValue[][]): CellValue[] => grid.flat();

/** The array form: a table wider than tall is searched along its first row and answers from its
 *  last row; any other along its first column, answering from its last column. */
export function arrayFormVectors(grid: CellValue[][]): LookupVectors {
  const columns = grid[0]?.length ?? 0;
  if (columns > grid.length) return { searched: grid[0] ?? [], answers: grid.at(-1) ?? [] };
  return { searched: grid.map((row) => row[0] ?? ""), answers: grid.map((row) => row.at(-1) ?? "") };
}

/** The answer at the position of the largest searched value not past `target`, passing over errors
 *  and values of another kind (what makes `LOOKUP(2,1/(condition),results)` find the last match);
 *  #N/A when there is none, or when the answers end before that position. */
export function lookupAnswer(target: CellValue, { searched, answers }: LookupVectors): CellValue {
  const index = approximateMatchIndex(searched, target, 1);
  return index === -1 ? NA_ERROR : (answers[index] ?? NA_ERROR);
}
