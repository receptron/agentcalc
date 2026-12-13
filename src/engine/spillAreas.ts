/**
 * The tables a sheet's formulas spilled, each as its anchor and the area it covers, from the cells
 * the calculation wrote them into. Pure: the calculator hands over what it recorded.
 */

import type { CellCoordinates } from "./cellCoordinates";
import type { ReadArea } from "./spillProbe";

/** A formula's table: the formula's cell and the rectangle it spilled across, that cell included. */
export interface SpillArea {
  /** The formula's cell. */
  anchor: CellCoordinates;
  /** The cells the answer fills, the formula's cell included. */
  area: ReadArea;
}

interface SpilledInto {
  row: number;
  col: number;
  anchor: CellCoordinates;
}

const grownToHold = (area: ReadArea, { row, col }: SpilledInto): ReadArea => ({
  top: Math.min(area.top, row),
  left: Math.min(area.left, col),
  bottom: Math.max(area.bottom, row),
  right: Math.max(area.right, col),
});

/** One entry per anchor, in the order its first spilled cell was recorded. */
export function spillAreasOf(spilled: Iterable<SpilledInto>): SpillArea[] {
  const byAnchor = new Map<string, SpillArea>();
  [...spilled].forEach((cell) => {
    const key = `${cell.anchor.row},${cell.anchor.col}`;
    const known = byAnchor.get(key);
    const start: ReadArea = { top: cell.anchor.row, left: cell.anchor.col, bottom: cell.anchor.row, right: cell.anchor.col };
    byAnchor.set(key, { anchor: cell.anchor, area: grownToHold(known?.area ?? start, cell) });
  });
  return [...byAnchor.values()];
}
