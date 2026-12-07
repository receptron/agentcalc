/**
 * Whether a table can spill from its formula's cell, told from its shape before it is built: it must
 * fit on the sheet from there, and every cell it covers but its own must be free. Pure.
 */
import { MAX_TABLE_CELLS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "./cellArray";
import type { TableShape } from "./arrayExpression";
import type { CellCoordinates } from "./cellCoordinates";

export const PAST_THE_EDGE = "Spill range goes past the edge of the sheet";
export const NOT_BLANK = "Spill range is not blank";

/** Whether a table holds more cells than a function may build (SEQUENCE refuses a size past it). */
export const isHugeTable = ({ rows, columns }: TableShape): boolean => rows * columns > MAX_TABLE_CELLS;

/** Whether a table of `shape` spilled from `anchor` would cover `cell`, other than the anchor itself. */
const covers = (anchor: CellCoordinates, { rows, columns }: TableShape, { row, col }: CellCoordinates): boolean =>
  row >= anchor.row && row < anchor.row + rows && col >= anchor.col && col < anchor.col + columns && !(row === anchor.row && col === anchor.col);

/** Why a table of `shape` cannot spill from `anchor`, or null when nothing says so: it goes past the
 *  sheet's edge, or a cell it covers is one of `taken`, when those are given. */
export function spillRefusal(anchor: CellCoordinates, shape: TableShape, taken?: readonly CellCoordinates[]): string | null {
  if (anchor.row + shape.rows > MAX_TABLE_ROWS || anchor.col + shape.columns > MAX_TABLE_COLUMNS) return PAST_THE_EDGE;
  return taken?.some((cell) => covers(anchor, shape, cell)) === true ? NOT_BLANK : null;
}
