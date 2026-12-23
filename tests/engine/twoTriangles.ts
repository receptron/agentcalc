// The edge list the GRAPH structure suites share: two triangles joined at c–d, written in A1:B7.

import type { StoredCellValue } from "../../src/engine/types.ts";

export const TWO_TRIANGLES: StoredCellValue[][] = [
  ["a", "b"],
  ["b", "c"],
  ["a", "c"],
  ["c", "d"],
  ["d", "e"],
  ["e", "f"],
  ["d", "f"],
];
export const RANGE = "A1:B7";
