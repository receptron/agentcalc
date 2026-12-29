// Which cells some rectangle covers, and whether a rectangle is filled, told by prefix sums: checked against a direct
// count of every cell, over generated rectangles in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { coveredCells, filledRectangles, type GridRectangle } from "../../src/engine/gridRectangles.ts";

const ROWS = 7;
const COLUMNS = 5;
const SEEDS = 300;
const RECTANGLES = 6;

/** A seeded generator (a linear congruence), so a failure names the seed that shows it. */
const randomFrom = (seed: number): ((below: number) => number) => {
  const state = { value: seed + 1 };
  const MULTIPLIER = 1_103_515_245;
  const INCREMENT = 12_345;
  const MODULUS = 2 ** 31;
  return (below) => {
    state.value = (state.value * MULTIPLIER + INCREMENT) % MODULUS;
    return state.value % below;
  };
};

/** A rectangle that may reach one past the grid on any side. */
const rectangleFrom = (random: (below: number) => number): GridRectangle => {
  const [firstRow, lastRow] = [random(ROWS + 2), random(ROWS + 2)].sort((a, b) => a - b);
  const [firstColumn, lastColumn] = [random(COLUMNS + 2), random(COLUMNS + 2)].sort((a, b) => a - b);
  return { startRow: firstRow ?? 0, endRow: lastRow ?? 0, startColumn: firstColumn ?? 0, endColumn: lastColumn ?? 0 };
};

const inside = (rectangle: GridRectangle, row: number, column: number): boolean =>
  row >= rectangle.startRow && row <= rectangle.endRow && column >= rectangle.startColumn && column <= rectangle.endColumn;
const fits = (rectangle: GridRectangle): boolean =>
  rectangle.startRow >= 1 && rectangle.startColumn >= 1 && rectangle.endRow <= ROWS && rectangle.endColumn <= COLUMNS;
const everyCell = (): [number, number][] => Array.from({ length: ROWS * COLUMNS }, (_, index) => [Math.floor(index / COLUMNS) + 1, (index % COLUMNS) + 1]);

describe("coveredCells", () => {
  it("covers a cell exactly where some rectangle inside the grid holds it", () => {
    Array.from({ length: SEEDS }, (_, seed) => {
      const random = randomFrom(seed);
      const rectangles = Array.from({ length: random(RECTANGLES) }, () => rectangleFrom(random));
      const covered = coveredCells(rectangles, ROWS, COLUMNS);
      everyCell().forEach(([row, column]) => {
        const expected = rectangles.some((rectangle) => fits(rectangle) && inside(rectangle, row, column));
        assert.equal(covered(row, column), expected, `seed ${seed} at ${row},${column}`);
      });
    });
  });

  it("covers nothing for no rectangle, an empty grid, one reaching outside it, or a reversed one", () => {
    assert.equal(coveredCells([{ startRow: 3, endRow: 2, startColumn: 1, endColumn: 1 }], ROWS, COLUMNS)(2, 1), false);
    assert.equal(coveredCells([], ROWS, COLUMNS)(1, 1), false);
    assert.equal(coveredCells([{ startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }], 0, 0)(1, 1), false);
    assert.equal(coveredCells([{ startRow: 0, endRow: 2, startColumn: 1, endColumn: 1 }], ROWS, COLUMNS)(1, 1), false);
    assert.equal(coveredCells([{ startRow: 1, endRow: ROWS + 1, startColumn: 1, endColumn: 1 }], ROWS, COLUMNS)(1, 1), false);
  });
});

describe("filledRectangles", () => {
  it("tells a rectangle filled exactly where every cell of it inside the grid is", () => {
    Array.from({ length: SEEDS }, (_, seed) => {
      const random = randomFrom(seed);
      const filledCells = new Set(
        everyCell()
          .filter(() => random(3) > 0)
          .map(([row, column]) => `${row},${column}`),
      );
      const isFilled = (row: number, column: number): boolean => filledCells.has(`${row},${column}`);
      const filled = filledRectangles(isFilled, ROWS, COLUMNS);
      Array.from({ length: RECTANGLES }, () => rectangleFrom(random)).forEach((rectangle) => {
        const expected = fits(rectangle) && everyCell().every(([row, column]) => !inside(rectangle, row, column) || isFilled(row, column));
        assert.equal(filled(rectangle), expected, `seed ${seed} ${JSON.stringify(rectangle)}`);
      });
    });
  });

  it("tells no rectangle filled on an empty grid, and a reversed one never", () => {
    assert.equal(filledRectangles(() => true, 0, 0)({ startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }), false);
    assert.equal(filledRectangles(() => true, ROWS, COLUMNS)({ startRow: 3, endRow: 2, startColumn: 1, endColumn: 1 }), false);
  });
});
