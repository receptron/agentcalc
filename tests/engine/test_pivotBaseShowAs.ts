// A pivot value field shown against a base field, rule by rule: a drawn pivot's axis nodes read back, Running Total
// In and (% ) Difference From over lines, and the blanks, errors and malformed input each rule meets.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { drawnAxisNodes, drawnPivot } from "../../src/engine/functions/pivotDrawnAxes.ts";
import { shownAgainstBase, type BaseRule } from "../../src/engine/functions/pivotBaseShowAs.ts";
import { tableShownAgainstBase } from "../../src/engine/functions/pivotShowAsTable.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR, errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

describe("drawnAxisNodes", () => {
  it("reads each block's last entry as its subtotal and the last entry as the grand total", () => {
    const keys = [
      ["East", "Tea"],
      ["East", "Coffee"],
      ["East", ""],
      ["West", "Tea"],
      ["West", ""],
      ["Total", ""],
    ];
    assert.deepEqual(
      drawnAxisNodes(keys, 2).map((node) => [node.level, ...node.key]),
      [[2, "East", "Tea"], [2, "East", "Coffee"], [1, "East"], [2, "West", "Tea"], [1, "West"], [0]],
    );
  });

  it("reads an item that is a blank cell as an item, not a subtotal", () => {
    const keys = [
      ["East", ""],
      ["East", ""],
      ["", "Tea"],
      ["", ""],
      ["Total", ""],
    ];
    assert.deepEqual(
      drawnAxisNodes(keys, 2).map((node) => node.level),
      [2, 1, 2, 1, 0],
    );
  });

  it("reads three fields, one field, no field and no entry", () => {
    const three = [
      ["a", "x", 1],
      ["a", "x", 2],
      ["a", "x", ""],
      ["a", "", ""],
      ["T", "", ""],
    ];
    assert.deepEqual(
      drawnAxisNodes(three, 3).map((node) => node.level),
      [3, 3, 2, 1, 0],
    );
    assert.deepEqual(
      drawnAxisNodes([["a"], ["b"], ["T"]], 1).map((node) => node.level),
      [1, 1, 0],
    );
    assert.deepEqual(
      drawnAxisNodes([[], []], 0).map((node) => node.level),
      [0, 0],
    );
    assert.deepEqual(drawnAxisNodes([], 2), []);
  });
});

describe("drawnPivot", () => {
  it("is null for a table too small for its shape or with no value field", () => {
    assert.equal(drawnPivot([["Region", "Sales"]], { rowFields: 1, columnFields: 0, valueFields: 1 }), null);
    assert.equal(drawnPivot([["Region"], ["a"]], { rowFields: 1, columnFields: 0, valueFields: 1 }), null);
    assert.equal(
      drawnPivot(
        [
          ["Region", "Sales"],
          ["a", 1],
        ],
        { rowFields: 1, columnFields: 0, valueFields: 0 },
      ),
      null,
    );
    assert.equal(drawnPivot([[""], ["Region"], ["a"]], { rowFields: 1, columnFields: 1, valueFields: 1 }), null);
  });

  it("finds the field names and each column node across its value columns", () => {
    const table: CellValue[][] = [
      ["", "Month", "", "", "", "", ""],
      ["", "Apr", "Apr", "Mar", "Mar", "Total", "Total"],
      ["Region", "Sales", "Qty", "Sales", "Qty", "Sales", "Qty"],
      ["East", 1, 2, 3, 4, 4, 6],
      ["Total", 1, 2, 3, 4, 4, 6],
    ];
    const pivot = drawnPivot(table, { rowFields: 1, columnFields: 1, valueFields: 2 });
    assert.deepEqual(pivot?.rowNames, ["Region"]);
    assert.deepEqual(pivot?.columnNames, ["Month"]);
    assert.deepEqual(
      pivot?.columns.map((node) => [node.level, ...node.key]),
      [[1, "Apr"], [1, "Mar"], [0]],
    );
    assert.equal(pivot?.headerRows, 3);
  });

  it("reads PIVOTBY over no rows, its column key rows folded away, as grand totals with no column field names", () => {
    const table: CellValue[][] = [
      [NA_ERROR, NA_ERROR],
      ["Region", "Sales"],
      ["Total", ""],
    ];
    assert.deepEqual(drawnPivot(table, { rowFields: 1, columnFields: 1, valueFields: 1 }), {
      headerRows: 2,
      rows: [{ level: 0, key: [] }],
      columns: [{ level: 0, key: [] }],
      rowNames: ["Region"],
      columnNames: null,
    });
    assert.equal(drawnPivot(table.slice(0, 2), { rowFields: 1, columnFields: 1, valueFields: 1 }), null);
    assert.equal(drawnPivot([["#N/A", "#N/A"], ...table.slice(1)], { rowFields: 1, columnFields: 1, valueFields: 1 }), null);
  });
});

const leaves = (items: readonly CellValue[]): { level: number; key: CellValue[] }[] => [
  ...items.map((item) => ({ level: 1, key: [item] })),
  { level: 0, key: [] },
];

const running: BaseRule = { showAs: "runningTotalIn", level: 1, item: null };
const fromPrevious: BaseRule = { showAs: "differenceFrom", level: 1, item: { kind: "previous" } };

const column = (values: readonly CellValue[]): CellValue[][] => values.map((value) => [value]);
const shownColumn = (items: readonly CellValue[], values: readonly CellValue[], rule: BaseRule): CellValue[] =>
  shownAgainstBase(leaves(items), column(values), rule).map((row) => row[0] ?? "");

describe("Running Total In", () => {
  it("adds up the items in drawn order, the grand total blank", () => {
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, 2, 3, 6], running), [1, 3, 6, ""]);
  });

  it("keeps a blank cell blank and adds nothing for it", () => {
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, "", 3, 4], running), [1, "", 4, ""]);
  });

  it("passes an error on to its own cell and every later one", () => {
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, NA_ERROR, 3, 4], running), [1, NA_ERROR, NA_ERROR, ""]);
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, NA_ERROR, "", 4], running), [1, NA_ERROR, "", ""]);
  });

  it("is #NUM! past the largest number, kept ahead of a later error; a difference past it too", () => {
    assert.deepEqual(shownColumn(["a", "b", "c"], [1e308, 1e308, NA_ERROR, 1], running), [1e308, NUM_ERROR, NUM_ERROR, ""]);
    assert.deepEqual(shownColumn(["a", "b"], [-1e308, 1e308, 1], fromPrevious), ["", NUM_ERROR, ""]);
  });

  it("restarts under each outer key, and runs across them for an outer base field", () => {
    const nodes = [
      { level: 2, key: ["East", 1] },
      { level: 2, key: ["East", 2] },
      { level: 1, key: ["East"] },
      { level: 2, key: ["West", 1] },
      { level: 2, key: ["West", 2] },
      { level: 1, key: ["West"] },
      { level: 0, key: [] },
    ];
    const cells = column([1, 2, 3, 10, 20, 30, 33]);
    assert.deepEqual(
      shownAgainstBase(nodes, cells, { ...running, level: 2 }).map((row) => row[0]),
      [1, 3, "", 10, 30, "", ""],
    );
    assert.deepEqual(
      shownAgainstBase(nodes, cells, running).map((row) => row[0]),
      [1, 2, 3, 11, 22, 33, ""],
    );
  });
});

describe("Difference From and % Difference From", () => {
  it("subtracts the previous or next item, blank where there is none", () => {
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, 4, 9, 14], fromPrevious), ["", 3, 5, ""]);
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, 4, 9, 14], { ...fromPrevious, item: { kind: "next" } }), [-3, -5, "", ""]);
  });

  it("subtracts a chosen item, its own cell blank, matched as text without case and a number as its text", () => {
    const fromB: BaseRule = { showAs: "differenceFrom", level: 1, item: { kind: "item", item: "B" } };
    assert.deepEqual(shownColumn(["a", "b", "c"], [1, 4, 9, 14], fromB), [-3, "", 5, ""]);
    const from2024: BaseRule = { showAs: "differenceFrom", level: 1, item: { kind: "item", item: "2024" } };
    assert.deepEqual(shownColumn([2023, 2024], [5, 7, 12], from2024), [-2, "", ""]);
  });

  it("divides by the base for % Difference From, #DIV/0! for a base of 0", () => {
    const percent: BaseRule = { ...fromPrevious, showAs: "percentDifferenceFrom" };
    assert.deepEqual(shownColumn(["a", "b", "c"], [2, 3, 6, 11], percent), ["", 0.5, 1, ""]);
    assert.deepEqual(shownColumn(["a", "b"], [0, 3, 3], percent), ["", DIV_ZERO_ERROR, ""]);
  });

  it("is blank for a base item absent, a base cell or own cell blank, and text", () => {
    const fromZ: BaseRule = { showAs: "differenceFrom", level: 1, item: { kind: "item", item: "z" } };
    assert.deepEqual(shownColumn(["a", "b"], [1, 2, 3], fromZ), ["", "", ""]);
    assert.deepEqual(shownColumn(["a", "b", "c"], ["", 4, "", 4], fromPrevious), ["", "", "", ""]);
    assert.deepEqual(shownColumn(["a", "b"], [1, "x", 1], fromPrevious), ["", "", ""]);
    assert.deepEqual(shownColumn(["a", "b"], [1, 2, 3], { ...fromPrevious, item: null }), ["", "", ""]);
  });

  it("passes on its own error first, then the base's", () => {
    assert.deepEqual(shownColumn(["a", "b"], [VALUE_ERROR, NA_ERROR, 1], fromPrevious), ["", NA_ERROR, ""]);
    assert.deepEqual(shownColumn(["a", "b"], [VALUE_ERROR, 2, 1], fromPrevious), ["", VALUE_ERROR, ""]);
    assert.deepEqual(shownColumn(["a", "b"], ["", NA_ERROR, 1], fromPrevious), ["", "", ""]);
    assert.deepEqual(shownColumn(["a", "b"], [NA_ERROR, "", 1], fromPrevious), ["", "", ""]);
  });
});

const PIVOT: CellValue[][] = [
  ["", "Month", "", ""],
  ["", "Apr", "Mar", "Total"],
  ["Region", "Sales", "Sales", "Sales"],
  ["East", 1, 2, 3],
  ["West", 10, "", 10],
  ["Total", 11, 2, 13],
];
const SHAPE = { rowFields: 1, columnFields: 1, valueFields: 1 };

describe("tableShownAgainstBase", () => {
  it("shows a row field's running total down, a column field's across, the headers kept", () => {
    const down = tableShownAgainstBase(PIVOT, SHAPE, { value: 1, showAs: "runningTotalIn", field: "region", item: null });
    assert.deepEqual(down, [...PIVOT.slice(0, 3), ["East", 1, 2, 3], ["West", 11, "", 13], ["Total", "", "", ""]]);
    const across = tableShownAgainstBase(PIVOT, SHAPE, { value: 1, showAs: "runningTotalIn", field: "Month", item: null });
    assert.deepEqual(across, [...PIVOT.slice(0, 3), ["East", 1, 3, ""], ["West", 10, "", ""], ["Total", 11, 13, ""]]);
  });

  it("is #VALUE! for a field it does not have, a value outside its value fields, or a table too small", () => {
    const request = { value: 1, showAs: "runningTotalIn" as const, field: "Region", item: null };
    assert.equal(errorCodeOf(tableShownAgainstBase(PIVOT, SHAPE, { ...request, field: "Sales" })), "#VALUE!");
    assert.equal(errorCodeOf(tableShownAgainstBase(PIVOT, SHAPE, { ...request, value: 2 })), "#VALUE!");
    assert.equal(errorCodeOf(tableShownAgainstBase(PIVOT, SHAPE, { ...request, value: 0 })), "#VALUE!");
    assert.equal(errorCodeOf(tableShownAgainstBase(PIVOT.slice(0, 3), SHAPE, request)), "#VALUE!");
  });
});
