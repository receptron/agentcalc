/**
 * A blank array element (blankElement.ts) where a lookup or a criteria reads a call's table: the blank cell
 * it stands for. A lookup reads a blank cell as null, which matches no 0 and no "" and which an
 * approximate search passes over; a criteria range reads it as "", told from a formula's empty text. Pure.
 */

import { isBlankElement } from "./blankElement";
import type { LookupCell } from "./functions/lookup-math";
import type { CellValue } from "./types";
import type { CriteriaCells } from "./sparseCells";

/** A cell of a call's table as the lookups read it: a blank element as a blank cell (null). */
export const lookupCellOf = (value: CellValue): LookupCell => (isBlankElement(value) ? null : value);

/** A call's table as the lookups read it, row by row. */
export const lookupRowsOf = (table: readonly (readonly CellValue[])[]): LookupCell[][] => table.map((row) => row.map(lookupCellOf));

/** A call's cells as a criteria range reads them: a blank element as a blank cell (""), and every other ""
 *  as the empty text it is, as a range's formula answering "" is told from a blank cell. */
export const calledCriteriaCells = (cells: readonly CellValue[]): CriteriaCells => ({
  values: cells.map((value) => (isBlankElement(value) ? "" : value)),
  emptyText: new Set(cells.flatMap((value, at) => (value === "" ? [at] : []))),
});
