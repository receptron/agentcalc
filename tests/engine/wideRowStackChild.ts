// Run by test_subtotalOversized.ts in a process of its own, without the JIT, so frames are the same size each time:
// finds the deepest stack at which a row of one kept run is still cut, then prints whether a row of thousands of kept
// runs is cut <argv[2]> frames shallower. Handed on as call arguments, those runs needed more stack than that margin.

import { indexToColumn } from "../../src/engine/parser.ts";
import { rangesWithout } from "../../src/engine/subtotalRanges.ts";

const COLUMNS = 16384;
const ROW = `A1:${indexToColumn(COLUMNS - 1)}1`;
const marginFrames = Number(process.argv[2]);
const columnOf = (ref: string): number => [...ref.replace(/\d+$/, "")].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0);
// One shape of check for both rows, so they differ only in how many runs they keep.
const skippingEvery =
  (period: number) =>
  (ref: string): boolean =>
    (columnOf(ref) - 1) % period === 0;
const cutAt = (depth: number, cut: () => string[]): string[] => (depth === 0 ? cut() : cutAt(depth - 1, cut));

function cuts(depth: number, period: number): boolean {
  try {
    return cutAt(depth, () => rangesWithout(ROW, skippingEvery(period))).length > 0;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function deepest(period: number, low: number, high: number): number {
  if (low >= high) return low;
  const middle = Math.ceil((low + high) / 2);
  return cuts(middle, period) ? deepest(period, middle, high) : deepest(period, low, middle - 1);
}

const reach = [...Array(32).keys()].map((power) => 2 ** power).find((depth) => !cuts(depth, COLUMNS)) ?? 0;
process.stdout.write(String(cuts(deepest(COLUMNS, 0, reach) - marginFrames, 2)));
