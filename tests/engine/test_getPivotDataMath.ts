import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import type { PivotTable } from "../../src/engine/pivotSpec.ts";
import { pivotSelection, type PivotPair } from "../../src/engine/functions/getPivotDataMath.ts";
import { NA_ERROR, REF_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray } from "../../src/engine/types.ts";

const GRID: CellArray = [
  ["Region", "Product", "Quarter", "Sales", "Qty"],
  ["East", "A", "Q1", 10, 1],
  ["East", "B", "Q1", 20, 2],
  ["West", "A", "Q2", 30, 3],
  ["east", "A", "Q2", 40, 4],
  ["West", "", 2024, 50, 5],
];

const pivotOf = (raw: Record<string, unknown> = {}): PivotTable => {
  const [pivot] = readPivotTables([{ source: "A1:E6", at: "H1", rows: ["Region", "Product"], columns: ["Quarter"], values: ["Sales"], ...raw }]).pivots;
  assert.ok(pivot);
  return pivot;
};

const pairs = (...flat: (string | number)[]): PivotPair[] =>
  Array.from({ length: flat.length / 2 }, (_, index) => ({ field: flat[2 * index] ?? "", item: flat[2 * index + 1] ?? "" }));

const rowsOf = (pivot: PivotTable, dataField: string, given: PivotPair[]) => {
  const selection = pivotSelection(pivot, GRID, dataField, given);
  return "rows" in selection ? selection.rows : selection;
};

describe("pivotSelection", () => {
  it("selects the source rows the items hold, matching names and items without case", () => {
    const pivot = pivotOf();
    assert.deepEqual(rowsOf(pivot, "Sales", []), [0, 1, 2, 3, 4]);
    assert.deepEqual(rowsOf(pivot, "sales", pairs("region", "EAST")), [0, 1, 3]);
    assert.deepEqual(rowsOf(pivot, "Sales", pairs("Region", "East", "Product", "A")), [0, 3]);
    assert.deepEqual(rowsOf(pivot, "Sales", pairs("Quarter", "Q2", "Region", "West")), [2]);
    assert.deepEqual(rowsOf(pivot, "Sales", pairs("Region", "West", "Product", "")), [4]);
    assert.deepEqual(rowsOf(pivot, "Sales", pairs("Quarter", 2024)), [4]);
    assert.deepEqual(pivotSelection(pivot, GRID, "Sales", []), {
      rows: [0, 1, 2, 3, 4],
      wholeRows: [0, 1, 2, 3, 4],
      valueColumn: 3,
      aggregation: "SUM",
      showAs: null,
    });
  });

  it("reads data_field as the value field's name or Excel's caption for it", () => {
    ["Sales", "Sum of Sales", "SUM OF SALES", "sum of sales"].forEach((name) => assert.deepEqual(rowsOf(pivotOf(), name, []), [0, 1, 2, 3, 4], name));
    assert.deepEqual(rowsOf(pivotOf({ values: [{ field: "Qty", function: "COUNTA" }] }), "Count of Qty", []), [0, 1, 2, 3, 4]);
    assert.deepEqual(rowsOf(pivotOf({ values: [{ field: "Qty", function: "COUNT" }] }), "Count Numbers of Qty", []), [0, 1, 2, 3, 4]);
    assert.deepEqual(rowsOf(pivotOf({ values: [{ field: "Qty", function: "STDEV.S" }] }), "StdDev of Qty", []), [0, 1, 2, 3, 4]);
    ["Qty", "Average of Sales", "Sum of", "", 3].forEach((name) => assert.equal(pivotSelection(pivotOf(), GRID, name, []), REF_ERROR, String(name)));
  });
});

describe("pivotSelection", () => {
  it("gives each value field its own function, telling a field taken twice apart by its caption", () => {
    const mixed = pivotOf({
      columns: [],
      values: [
        { field: "Sales", function: "SUM" },
        { field: "Qty", function: "AVERAGE" },
        { field: "Sales", function: "MAX" },
      ],
    });
    const read = (name: string) => {
      const selection = pivotSelection(mixed, GRID, name, []);
      return "rows" in selection ? [selection.valueColumn, selection.aggregation] : selection;
    };
    assert.deepEqual(read("Qty"), [4, "AVERAGE"]);
    assert.deepEqual(read("Average of Qty"), [4, "AVERAGE"]);
    assert.deepEqual(read("Sales"), [3, "SUM"]);
    assert.deepEqual(read("Max of Sales"), [3, "MAX"]);
    assert.deepEqual(read("sum of sales"), [3, "SUM"]);
    assert.equal(read("Sum of Qty"), REF_ERROR);
    assert.equal(read("Average of Sales"), REF_ERROR);
    const counted = pivotOf({
      columns: [],
      values: [
        { field: "Qty", function: "COUNT" },
        { field: "Qty", function: "COUNTA" },
      ],
    });
    const countOf = (name: string) => {
      const selection = pivotSelection(counted, GRID, name, []);
      return "rows" in selection ? selection.aggregation : selection;
    };
    assert.equal(countOf("Count of Qty"), "COUNTA");
    assert.equal(countOf("COUNT of Qty"), "COUNTA");
    assert.equal(countOf("Count Numbers of Qty"), "COUNT");
    assert.equal(countOf("COUNTA of Qty"), "COUNTA");
  });

  it("is #REF! for what the pivot draws no cell for", () => {
    const pivot = pivotOf();
    const refused: PivotPair[][] = [
      pairs("Product", "A"),
      pairs("Region", "East", "Region", "East"),
      pairs("Qty", 1),
      pairs("Nothing", "East"),
      pairs("Region", "North"),
      pairs("Region", "West", "Product", "A", "Quarter", "Q1"),
      pairs("Region", NA_ERROR.code),
    ];
    refused.forEach((given) => assert.equal(pivotSelection(pivot, GRID, "Sales", given), REF_ERROR, JSON.stringify(given)));
    assert.equal(pivotSelection(pivot, GRID, "Sales", [{ field: "Region", item: NA_ERROR }]), REF_ERROR);
  });
});

describe("pivotSelection", () => {
  it("reads the column grand total of several value fields under column fields, which the pivot draws as Excel's PivotTable does", () => {
    const pivot = pivotOf({ values: ["Sales", "Qty"] });
    assert.deepEqual(rowsOf(pivot, "Qty", pairs("Region", "East")), [0, 1, 3]);
    assert.deepEqual(rowsOf(pivot, "Qty", pairs("Region", "East", "Quarter", "Q1")), [0, 1]);
    assert.deepEqual(rowsOf(pivotOf({ values: ["Sales", "Qty"], columns: [] }), "Qty", pairs("Region", "East")), [0, 1, 3]);
  });

  it("is #REF! for a field the source's header does not hold, and for a source with no rows", () => {
    const pivot = pivotOf({ rows: ["Region", "Missing"] });
    assert.equal(pivotSelection(pivot, GRID, "Sales", pairs("Missing", "x")), REF_ERROR);
    assert.equal(pivotSelection(pivotOf(), [GRID[0] ?? []], "Sales", []), REF_ERROR);
    assert.equal(pivotSelection(pivotOf(), [], "Sales", []), REF_ERROR);
    assert.equal(pivotSelection(pivotOf({ values: ["Profit"] }), GRID, "Profit", []), REF_ERROR);
  });
});
