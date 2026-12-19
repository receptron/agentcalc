// Sheets and comparisons shared by the GPR tests.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { rangeAt, type Cells } from "./latentSheet.ts";

/** Every number within `tolerance` of the expected relative to the expected itself (an expected 0 exactly). */
export function expectRelative(actual: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: number, label: string): void {
  assert.equal(actual.length, expected.length, `${label}: rows`);
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const cell = actual[r]?.[c];
      const close = typeof cell === "number" && (cell === value || Math.abs(cell - value) <= tolerance * Math.abs(value));
      assert.ok(close, `${label} [${r}][${c}]: ${String(cell)} vs ${value}`);
    }),
  );
}

const widthOf = (points: readonly number[][]): number => points[0]?.length ?? 0;

/** Points, then values, then the asked points, side by side on sheet S. */
export const sheetOf = (points: number[][], values: number[], asked: number[][]): Cells =>
  Array.from({ length: Math.max(points.length, asked.length) }, (_, row) => [
    ...(points[row] ?? Array.from({ length: widthOf(points) }, () => "")),
    values[row] ?? "",
    ...(asked[row] ?? []),
  ]);

/** The x, y and new_x ranges of `sheetOf`'s layout. */
export function gprRanges(points: number[][], values: number[], asked: number[][]): string {
  const width = widthOf(points);
  return [rangeAt(0, width, points.length), rangeAt(width, 1, values.length), rangeAt(width + 1, width, asked.length)].join(", ");
}
