// The axis plan GROUPBY and PIVOTBY share (axisNodes) and PIVOTBY's layout (pivotTable), as pure
// functions. Expected layouts follow Excel's recorded answers (formulon oracle, Excel 365 Mac en-US,
// pivotby.golden.json), named at each case.

import { singleFunction } from "../../src/engine/functions/groupFunctionLayout.ts";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { axisNodes, type Group } from "../../src/engine/functions/group-by-math.ts";
import { pivotTable, type PivotData, type PivotOptions } from "../../src/engine/functions/pivotLayout.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";

const group = (key: CellValue[], rows: number[]): Group => ({ key, rows });
const shape = (nodes: ReturnType<typeof axisNodes>): string[] => nodes.map((node) => `${node.level}:${node.key.map(String).join("/")}`);

describe("axisNodes", () => {
  const groups = [group(["A", "x"], [0]), group(["A", "y"], [1]), group(["B", "x"], [2])];

  it("gives the groups alone below depth 2", () => {
    [0, 1, -1].forEach((depth) => assert.deepEqual(shape(axisNodes(groups, 2, depth)), ["2:A/x", "2:A/y", "2:B/x"]));
  });

  it("follows each block with its subtotal, or leads it when negative, with the block's rows", () => {
    assert.deepEqual(shape(axisNodes(groups, 2, 2)), ["2:A/x", "2:A/y", "1:A", "2:B/x", "1:B"]);
    assert.deepEqual(shape(axisNodes(groups, 2, -2)), ["1:A", "2:A/x", "2:A/y", "1:B", "2:B/x"]);
    assert.deepEqual(axisNodes(groups, 2, 2)[2]?.rows, [0, 1]);
  });

  it("subtotals only the prefixes shorter than the depth, and none past the keys", () => {
    const three = [group(["A", "x", 1], [0]), group(["A", "x", 2], [1]), group(["A", "y", 1], [2])];
    assert.deepEqual(shape(axisNodes(three, 3, 2)), ["3:A/x/1", "3:A/x/2", "3:A/y/1", "1:A"]);
    assert.deepEqual(shape(axisNodes(three, 3, 3)), ["3:A/x/1", "3:A/x/2", "2:A/x", "3:A/y/1", "2:A/y", "1:A"]);
    assert.deepEqual(shape(axisNodes(three, 3, 9)), shape(axisNodes(three, 3, 3)));
  });

  it("keeps a group that sorted last for an error in its key with the others sharing its prefix", () => {
    const sorted = [group(["b", "A", "p"], [0]), group(["b", "B", "q"], [1]), group(["b", "a", DIV_ZERO_ERROR], [2])];
    assert.deepEqual(shape(axisNodes(sorted, 3, 2)), ["3:b/A/p", "3:b/a/#DIV/0!", "3:b/B/q", "1:b"]);
  });

  it("has nothing for no groups", () => {
    assert.deepEqual(axisNodes([], 2, 2), []);
  });
});

const sum = (values: CellArray): CellValue => values.reduce((total, row) => total + (typeof row[0] === "number" ? row[0] : 0), 0);
const ascending = { keyOrders: [1], valueColumn: null, valueOrder: 1, named: [] };
const options = (changes: Partial<PivotOptions>): PivotOptions => ({
  rowDepth: 1,
  columnDepth: 1,
  rowPlan: ascending,
  columnPlan: ascending,
  labels: null,
  relativeTo: 0,
  ...changes,
});
const data = (values: CellArray): PivotData => ({
  rowKeys: [["A"], ["B"], ["A"]],
  columnKeys: [["X"], ["Y"], ["X"]],
  values,
  included: [true, true, true],
  functions: singleFunction(sum),
});

describe("pivotTable", () => {
  it("lays out several value columns, the Total columns blank (pivotby_multi_values_basic)", () => {
    assert.deepEqual(
      pivotTable(
        data([
          [1, 10],
          [2, 20],
          [3, 30],
        ]),
        options({}),
      ),
      [
        ["", "X", "X", "Y", "Y", "合計", "合計"],
        ["A", 4, 40, "", "", "", ""],
        ["B", "", "", 2, 20, "", ""],
        ["合計", 4, 40, 2, 20, "", ""],
      ],
    );
  });

  it("puts the column field names over the body, past a Total column first", () => {
    const labels = { row: ["r"], column: ["c"], value: ["v"] };
    const table = pivotTable(data([[1], [2], [3]]), options({ columnDepth: -1, labels }));
    assert.deepEqual(table.slice(0, 3), [
      ["", "", "c", ""],
      ["", "合計", "X", "Y"],
      ["r", "v", "v", "v"],
    ]);
  });

  it("drops the totals at 0 and blanks a cell no row reaches", () => {
    assert.deepEqual(pivotTable(data([[1], [2], [3]]), options({ rowDepth: 0, columnDepth: 0 })), [
      ["", "X", "Y"],
      ["A", 4, ""],
      ["B", "", 2],
    ]);
  });
});
