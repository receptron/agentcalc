/**
 * Rectangles on a grid of `rows` × `columns` cells, rows and columns 1-based: which cells any of them covers, and how
 * many cells of a rectangle are filled, each told in time linear in the grid and the rectangles, however they overlap.
 * Pure.
 */

export interface GridRectangle {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
}

/** A grid's counts, one more row and column than the grid, its first row and column zero. */
interface Counts {
  values: Int32Array;
  width: number;
}

const newCounts = (rows: number, columns: number): Counts => ({ values: new Int32Array((rows + 1) * (columns + 1)), width: columns + 1 });
const countAt = (counts: Counts, row: number, column: number): number => counts.values[row * counts.width + column] ?? 0;
const addAt = (counts: Counts, row: number, column: number, value: number): void => {
  const index = row * counts.width + column;
  counts.values[index] = (counts.values[index] ?? 0) + value;
};

/** `counts` summed from the top left, each cell then counting every cell above and left of it, itself included. */
function summedFromTopLeft(counts: Counts, rows: number, columns: number): Counts {
  for (let row = 1; row <= rows; row += 1) {
    for (let column = 1; column <= columns; column += 1) {
      addAt(counts, row, column, countAt(counts, row - 1, column) + countAt(counts, row, column - 1) - countAt(counts, row - 1, column - 1));
    }
  }
  return counts;
}

/** Whether `rectangle` runs forward and lies within a `rows` × `columns` grid. */
const fitsGrid = (rectangle: GridRectangle, rows: number, columns: number): boolean =>
  rectangle.startRow >= 1 &&
  rectangle.startColumn >= 1 &&
  rectangle.startRow <= rectangle.endRow &&
  rectangle.startColumn <= rectangle.endColumn &&
  rectangle.endRow <= rows &&
  rectangle.endColumn <= columns;

/** Whether some rectangle covers the cell at `row`, `column`, told for every cell: each rectangle marked at its corners. */
export function coveredCells(rectangles: readonly GridRectangle[], rows: number, columns: number): (row: number, column: number) => boolean {
  const corners = newCounts(rows + 1, columns + 1);
  rectangles
    .filter((rectangle) => fitsGrid(rectangle, rows, columns))
    .forEach(({ startRow, endRow, startColumn, endColumn }) => {
      addAt(corners, startRow, startColumn, 1);
      addAt(corners, startRow, endColumn + 1, -1);
      addAt(corners, endRow + 1, startColumn, -1);
      addAt(corners, endRow + 1, endColumn + 1, 1);
    });
  const covering = summedFromTopLeft(corners, rows, columns);
  return (row, column) => countAt(covering, row, column) > 0;
}

/** Whether every cell of a rectangle is filled, `isFilled` telling each cell of the grid once. */
export function filledRectangles(isFilled: (row: number, column: number) => boolean, rows: number, columns: number): (rectangle: GridRectangle) => boolean {
  const filled = newCounts(rows, columns);
  for (let row = 1; row <= rows; row += 1) for (let column = 1; column <= columns; column += 1) if (isFilled(row, column)) addAt(filled, row, column, 1);
  const summed = summedFromTopLeft(filled, rows, columns);
  return (rectangle) => {
    if (!fitsGrid(rectangle, rows, columns)) return false;
    const { startRow, endRow, startColumn, endColumn } = rectangle;
    const count =
      countAt(summed, endRow, endColumn) -
      countAt(summed, startRow - 1, endColumn) -
      countAt(summed, endRow, startColumn - 1) +
      countAt(summed, startRow - 1, startColumn - 1);
    return count === (endRow - startRow + 1) * (endColumn - startColumn + 1);
  };
}
