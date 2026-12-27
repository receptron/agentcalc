import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveIndexArea, resolveIndexSpan, type RangeBounds } from "../../src/engine/formulaRefs.ts";

const SEED = 874;
const CASES = 20000;
const SPREAD_SHARE = 0.2;
const SPREAD = 30;
const WHOLE_COLUMN_ROWS = 1048576;
const POSITIONS = [0, 1, 2, -1, -0.5, 0.5, 0.9, 1.5, 3.7, 11, 12, 13, 25, NaN, Infinity, -Infinity, -0];

/** A linear congruential stream from `seed`, in [0, 1). */
const stream = (seed: number): (() => number) => {
  const state = { value: seed };
  return () => {
    state.value = (state.value * 1103515245 + 12345) % 2147483648;
    return state.value / 2147483648;
  };
};

/** The corners INDEX picks as `resolveIndexArea` lists them: its first and last row and column. */
const listedCorners = (bounds: RangeBounds, row: number, column: number): string => {
  const area = resolveIndexArea(bounds, row, column);
  if (area === null) return "outside";
  const corners = [area.rows[0], area.rows.at(-1), area.colIndexes[0], area.colIndexes.at(-1)];
  return corners.includes(undefined) ? "none" : corners.join(",");
};

/** The corners `resolveIndexSpan` counts. */
const countedCorners = (bounds: RangeBounds, row: number, column: number): string => {
  const span = resolveIndexSpan(bounds, row, column);
  if (span === null) return "outside";
  if (span.endRow < span.startRow || span.endCol < span.startCol) return "none";
  return [span.startRow, span.endRow, span.startCol, span.endCol].join(",");
};

describe("resolveIndexSpan", () => {
  it(`picks the corners resolveIndexArea lists (seed ${SEED})`, () => {
    const next = stream(SEED);
    const position = (): number => (next() < SPREAD_SHARE ? next() * SPREAD - SPREAD / 6 : (POSITIONS[Math.floor(next() * POSITIONS.length)] ?? 0));
    Array.from({ length: CASES }).forEach(() => {
      const [startRow, startCol] = [1 + Math.floor(next() * 20), Math.floor(next() * 20)];
      const bounds = { sheetPrefix: "", startRow, startCol, endRow: startRow + Math.floor(next() * 12) - 2, endCol: startCol + Math.floor(next() * 12) - 2 };
      const [row, column] = [position(), position()];
      assert.equal(countedCorners(bounds, row, column), listedCorners(bounds, row, column), JSON.stringify({ bounds, row, column }));
    });
  });

  it("counts a whole column picked by a 0 position", () => {
    const column = { sheetPrefix: "", startRow: 1, startCol: 1, endRow: WHOLE_COLUMN_ROWS, endCol: 1 };
    assert.deepEqual(resolveIndexSpan(column, 0, 1), { startRow: 1, endRow: WHOLE_COLUMN_ROWS, startCol: 1, endCol: 1 });
  });
});
