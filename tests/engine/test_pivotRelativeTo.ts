// PIVOTBY's relative_to as pure functions. The totals each value names follow Excel's recorded answers
// (formulon oracle, Mac Excel 365 ja-JP, pivotby.golden.json: relative_to_013 to relative_to_016 for
// 1 to 4, relative_to_017 to relative_to_019 for the refused values); the whole layouts are checked
// against those cases in test_groupByExcel.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AxisNode } from "../../src/engine/functions/group-by-math.ts";
import { parentRows, relativeAxes, relativeRows, relativeToOf, RELATIVE_TO } from "../../src/engine/functions/pivotRelativeTo.ts";
import type { CellArray } from "../../src/engine/types.ts";

// relative_to_013's data: rows (x,p) (x,q) (y,p) (y,q) (x,p), columns c d c c d.
const rowKeys: CellArray = [
  ["x", "p"],
  ["x", "q"],
  ["y", "p"],
  ["y", "q"],
  ["x", "p"],
];
const columnKeys: CellArray = [["c"], ["d"], ["c"], ["c"], ["d"]];
const allRows = [0, 1, 2, 3, 4];
const node = (level: number, key: AxisNode["key"], rows: number[]): AxisNode => ({ level, key, rows });

const xp = node(2, ["x", "p"], [0, 4]);
const x = node(1, ["x"], [0, 1, 4]);
const grand = node(0, [], allRows);
const c = node(1, ["c"], [0, 2, 3]);
const d = node(1, ["d"], [1, 4]);

const sorted = (rows: readonly number[]): number[] => [...rows].toSorted((a, b) => a - b);

const totalOf = (relativeTo: Parameters<typeof relativeRows>[0], row: AxisNode, column: AxisNode): number[] =>
  sorted(relativeRows(relativeTo, row, column, relativeAxes(rowKeys, columnKeys, allRows)));

describe("relativeToOf", () => {
  it("reads 0 to 4, truncating a fraction toward zero", () => {
    [0, 1, 2, 3, 4].forEach((value) => assert.equal(relativeToOf(value), value));
    assert.equal(relativeToOf(1.9), 1);
    assert.equal(relativeToOf(4.5), 4);
    assert.equal(relativeToOf(-0.5), 0);
  });

  it("refuses any other number (relative_to_017, relative_to_018)", () => {
    [5, -1, 4.9e10, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((value) => assert.equal(relativeToOf(value), null, String(value)));
  });
});

describe("parentRows", () => {
  it("gives a leaf of a two-key axis the rows sharing its first key", () => {
    assert.deepEqual(parentRows(xp, rowKeys, allRows), [0, 1, 4]);
    assert.deepEqual(parentRows(node(2, ["y", "q"], [3]), rowKeys, allRows), [2, 3]);
  });

  it("gives a first-level node, the whole axis or a single-key leaf all the rows", () => {
    [x, grand, c].forEach((each) => assert.deepEqual(parentRows(each, rowKeys, allRows), allRows));
  });

  it("drops one key from a deeper node, and keeps only the rows it is given", () => {
    const keys: CellArray = [
      ["a", "m", 1],
      ["a", "m", 2],
      ["a", "n", 1],
      ["b", "m", 1],
    ];
    assert.deepEqual(parentRows(node(3, ["a", "m", 1], [0]), keys, [0, 1, 2, 3]), [0, 1]);
    assert.deepEqual(parentRows(node(2, ["a", "m"], [0, 1]), keys, [0, 1, 2, 3]), [0, 1, 2]);
    assert.deepEqual(parentRows(node(3, ["a", "m", 1], [0]), keys, [0, 2, 3]), [0]);
  });

  it("finds nothing for no rows, and skips a row with no keys", () => {
    assert.deepEqual(parentRows(xp, rowKeys, []), []);
    assert.deepEqual(parentRows(xp, [["x", "p"]], [0, 1]), [0]);
  });
});

describe("relativeRows", () => {
  it("0: the column's rows", () => {
    assert.deepEqual(totalOf(RELATIVE_TO.columnTotal, xp, c), [0, 2, 3]);
    assert.deepEqual(totalOf(RELATIVE_TO.columnTotal, xp, grand), allRows);
  });

  it("1: the row's rows, whatever the column (relative_to_013: x/p is 1/6 under c)", () => {
    assert.deepEqual(totalOf(RELATIVE_TO.rowTotal, xp, c), [0, 4]);
    assert.deepEqual(totalOf(RELATIVE_TO.rowTotal, x, d), [0, 1, 4]);
  });

  it("2: every row (relative_to_014)", () => {
    assert.deepEqual(totalOf(RELATIVE_TO.grandTotal, xp, c), allRows);
    assert.deepEqual(totalOf(RELATIVE_TO.grandTotal, grand, grand), allRows);
  });

  it("3: the row's rows within the column's parent, the whole axis for a single-key column (relative_to_015 equals 013)", () => {
    assert.deepEqual(totalOf(RELATIVE_TO.parentColumnTotal, xp, c), totalOf(RELATIVE_TO.rowTotal, xp, c));
    assert.deepEqual(totalOf(RELATIVE_TO.parentColumnTotal, x, grand), [0, 1, 4]);
  });

  it("4: the column's rows within the row's parent (relative_to_016: x/p under c is 1 of x's c)", () => {
    assert.deepEqual(totalOf(RELATIVE_TO.parentRowTotal, xp, c), [0]);
    assert.deepEqual(totalOf(RELATIVE_TO.parentRowTotal, node(2, ["y", "q"], [3]), c), [2, 3]);
    assert.deepEqual(totalOf(RELATIVE_TO.parentRowTotal, x, c), [0, 2, 3]);
  });

  it("is empty where the total holds no rows", () => {
    const empty = node(2, ["z", "z"], []);
    assert.deepEqual(totalOf(RELATIVE_TO.rowTotal, empty, c), []);
    assert.deepEqual(totalOf(RELATIVE_TO.parentRowTotal, empty, c), []);
    assert.deepEqual(totalOf(RELATIVE_TO.parentColumnTotal, empty, c), []);
  });
});
