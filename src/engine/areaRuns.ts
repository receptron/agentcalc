/**
 * An area's places in reading order, cut into runs: the cells of one row that lie inside the grid,
 * and the places between them that lie past it. A range written corner to corner can cover a million
 * rows of which the sheet holds a handful (`B1:B1048576`), and every place past the grid reads alike,
 * so a read visits the cells of the inside runs and fills each run past the grid in one step. The
 * runs cost one per row inside the grid, however many rows the area covers. Pure.
 */
import type { CellArea, GridReach } from "./cellArea";

/** Cells of one row inside the grid, both ends included. */
export interface InsideRun {
  row: number;
  firstCol: number;
  lastCol: number;
}

/** A count of places in a row past the grid, or in rows past it. */
interface BlankRun {
  blanks: number;
}

export type AreaRun = InsideRun | BlankRun;

export const isInsideRun = (run: AreaRun): run is InsideRun => "row" in run;

/** The run of `count` places past the grid, appended to `runs` and merged into a blank run before it. */
function pushBlanks(runs: AreaRun[], count: number): void {
  if (count <= 0) return;
  const last = runs.at(-1);
  if (last && !isInsideRun(last)) runs[runs.length - 1] = { blanks: last.blanks + count };
  else runs.push({ blanks: count });
}

/** One row of the area inside the grid's rows: the places left of column 0, the cells inside the
 *  row's length, then the places past it. */
function pushRow(runs: AreaRun[], { firstCol, lastCol }: CellArea, row: number, rowLength: number): void {
  const [insideFirst, insideLast] = [Math.max(firstCol, 0), Math.min(lastCol, rowLength - 1)];
  if (insideFirst > insideLast) return pushBlanks(runs, lastCol - firstCol + 1);
  pushBlanks(runs, insideFirst - firstCol);
  runs.push({ row, firstCol: insideFirst, lastCol: insideLast });
  pushBlanks(runs, lastCol - insideLast);
}

/** The rows of the area that may hold a cell: those from row 0 to the grid's last. */
const rowsInGrid = ({ firstRow, lastRow }: CellArea, reach: GridReach): number[] => {
  const [first, last] = [Math.max(firstRow, 0), Math.min(lastRow, reach.rows - 1)];
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, offset) => first + offset);
};

/** The area's places in reading order as runs; consecutive places past the grid make one run. An
 *  empty area (a last row or column before the first) has no runs. */
export function areaRuns(area: CellArea, reach: GridReach): AreaRun[] {
  const width = area.lastCol - area.firstCol + 1;
  if (width <= 0 || area.lastRow < area.firstRow) return [];
  const runs: AreaRun[] = [];
  const inGrid = rowsInGrid(area, reach);
  const rowsBefore = Math.min(area.lastRow, -1) - area.firstRow + 1;
  pushBlanks(runs, Math.max(rowsBefore, 0) * width);
  inGrid.forEach((row) => pushRow(runs, area, row, reach.rowLength(row)));
  const rowsAfter = area.lastRow - Math.max(area.firstRow, reach.rows, 0) + 1;
  pushBlanks(runs, Math.max(rowsAfter, 0) * width);
  return runs;
}
