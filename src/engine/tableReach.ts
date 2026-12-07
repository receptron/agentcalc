/**
 * How far each formula's answer reached in one calculation: the formula's own cell, and the cells its
 * table spilled into. The next calculation of the same sheet reads it to leave out an early
 * calculation that could not reach the cells read, so the formula is calculated in its turn.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { ReadArea } from "./spillProbe";

/** Each formula's reach, by its cell's key across the workbook. */
export type TableReach = ReadonlyMap<string, ReadArea>;

/** The area from a formula's cell to the last cell its table spilled into. */
export const reachOfAnswer = (anchor: CellCoordinates, spilled: readonly CellCoordinates[]): ReadArea =>
  spilled.reduce<ReadArea>((area, { row, col }) => ({ ...area, bottom: Math.max(area.bottom, row), right: Math.max(area.right, col) }), {
    top: anchor.row,
    left: anchor.col,
    bottom: anchor.row,
    right: anchor.col,
  });

const areasOverlap = (a: ReadArea, b: ReadArea): boolean => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;

/** Whether an earlier calculation found the formula at `key` answering short of `area`. */
export const knownNotToReach = (known: TableReach, key: string, area: ReadArea): boolean => {
  const reach = known.get(key);
  return reach !== undefined && !areasOverlap(reach, area);
};

const sameArea = (a: ReadArea, b: ReadArea | undefined): boolean =>
  b !== undefined && a.top === b.top && a.left === b.left && a.bottom === b.bottom && a.right === b.right;

/** Whether two calculations' formulas reached the same cells. */
export const sameReach = (a: TableReach, b: TableReach): boolean => a.size === b.size && [...a].every(([key, area]) => sameArea(area, b.get(key)));
