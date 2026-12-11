/**
 * The rectangle a range covers, and the cells of it a read has to visit. A range written corner to
 * corner can cover the whole sheet (`B2:XFD1048576`, seventeen billion cells), so a read that only
 * looks at cells holding something visits the part inside the grid and never lists the rest. Pure.
 */

/** A rectangle of cells, rows and columns 0-based, both ends included. */
export interface CellArea {
  firstRow: number;
  lastRow: number;
  firstCol: number;
  lastCol: number;
}

export interface CellPlace {
  row: number;
  col: number;
}

/** How far a grid reaches: its row count, and each row's length. Past them every cell is blank. */
export interface GridReach {
  rows: number;
  rowLength: (row: number) => number;
}

/** The cells of rows `firstRow` to `lastRow`, each from `firstCol` to its `lastColOf(row)`, in reading order.
 *  Plain loops: every range read lists its cells here, and `Array.from` costs a call per element. */
function placesOfRows(firstRow: number, lastRow: number, firstCol: number, lastColOf: (row: number) => number): CellPlace[] {
  const places: CellPlace[] = [];
  for (let row = firstRow; row <= lastRow; row += 1) {
    const lastCol = lastColOf(row);
    for (let col = firstCol; col <= lastCol; col += 1) places.push({ row, col });
  }
  return places;
}

/** How many cells the area covers. */
export const areaSize = ({ firstRow, lastRow, firstCol, lastCol }: CellArea): number => (lastRow - firstRow + 1) * (lastCol - firstCol + 1);

/** Every cell of the area in reading order: top to bottom, left to right. */
export const areaCells = ({ firstRow, lastRow, firstCol, lastCol }: CellArea): CellPlace[] => placesOfRows(firstRow, lastRow, firstCol, () => lastCol);

/** The cells of the area inside the grid, in reading order: the only ones that can hold something. */
export const areaCellsInGrid = (area: CellArea, grid: GridReach): CellPlace[] =>
  placesOfRows(Math.max(area.firstRow, 0), Math.min(area.lastRow, grid.rows - 1), area.firstCol, (row) => Math.min(area.lastCol, grid.rowLength(row) - 1));

/** Whether `holds` is true of every row from `firstRow` to `lastRow`. */
function rowsWithin(firstRow: number, lastRow: number, holds: (row: number) => boolean): boolean {
  for (let row = firstRow; row <= lastRow; row += 1) if (!holds(row)) return false;
  return true;
}

/** Whether every cell of the area lies inside the grid. */
export const isAreaInGrid = (area: CellArea, grid: GridReach): boolean =>
  area.firstRow >= 0 && area.firstCol >= 0 && area.lastRow < grid.rows && rowsWithin(area.firstRow, area.lastRow, (row) => area.lastCol < grid.rowLength(row));

type Rows = readonly (readonly unknown[] | undefined)[];

/** How far one grid reaches. */
export const reachOf = (grid: Rows): GridReach => ({ rows: grid.length, rowLength: (row) => grid[row]?.length ?? 0 });

/** The reach of two grids together: a sheet as written and as calculated, which a spill can widen. */
export const unitedReach = (first: Rows, second: Rows): GridReach => ({
  rows: Math.max(first.length, second.length),
  rowLength: (row) => Math.max(first[row]?.length ?? 0, second[row]?.length ?? 0),
});
