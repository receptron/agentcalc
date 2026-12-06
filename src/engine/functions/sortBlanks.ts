/**
 * A blank cell in what SORT and SORTBY sort: Excel puts it after every value, errors included, in
 * either order (`SORT(A1:A3)` with A2 blank is {1;2;0}), and the spill shows it as 0. A cell holding a
 * formula, or a table's spill, is not blank whatever it answers. Pure.
 */

import type { CriteriaCells } from "../sparseCells";

/** Which cells of a range's blank-keeping read are blank: read as "", not a formula's empty text, and not
 *  `answered` (a formula's or a spill's place, which the read may give as "" too). */
export const blankCellsOf = ({ values, emptyText }: CriteriaCells, answered: (place: number) => boolean = () => false): boolean[] =>
  values.map((value, place) => value === "" && !emptyText.has(place) && !answered(place));

/** The order of two cells by blankness alone: a blank one after any other, two alike left to their values. */
export const blankOrder = (leftBlank: boolean, rightBlank: boolean): number => Number(leftBlank) - Number(rightBlank);

/** Rows of flags turned into columns; a short row's missing flag is false. */
export function transposedFlags(rows: readonly (readonly boolean[])[]): boolean[][] {
  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  return Array.from({ length: width }, (_, col) => rows.map((row) => row[col] === true));
}
