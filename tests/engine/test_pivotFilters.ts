// Pivot report filters (#1180): read from `filters`, drawn above the table, and the table counting only
// the rows they keep — the same table as the pivot without filters over the source with those rows
// removed, and GETPIVOTDATA reading it likewise. Rerun the generated checks with PIVOT_FILTERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculatedSheet, pivotSheets, SALES } from "./pivotWorkbook.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { ALL_ITEMS_LABEL, SEVERAL_ITEMS_LABEL, filterKeeps, filterLabel, readPivotFilters } from "../../src/engine/pivotFilters.ts";
import type { PivotItem } from "../../src/engine/pivotSpec.ts";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";

describe("readPivotFilters", () => {
  it("reads fields and items, trimming the field, keeping items as written", () => {
    assert.deepEqual(readPivotFilters([{ field: " Year ", items: [2024, "x", true] }, { field: "Region" }], ["Product"]), [
      { field: "Year", items: [2024, "x", true] },
      { field: "Region", items: [] },
    ]);
    assert.deepEqual(readPivotFilters(undefined, ["Region"]), []);
  });
  it("says why it cannot read them", () => {
    const cases: [unknown, string][] = [
      ["Region", "must be a list"],
      [[{ items: ["x"] }], '{"field", "items"}'],
      [[{ field: "" }], '{"field", "items"}'],
      [[7], '{"field", "items"}'],
      [[{ field: "Year", items: [] }], '"items"'],
      [[{ field: "Year", items: "2024" }], '"items"'],
      [[{ field: "Year", items: [null] }], '"items"'],
      [[{ field: "Year", items: [{ v: 1 }] }], '"items"'],
      [[{ field: "region" }], "once"],
      [[{ field: "Year" }, { field: "YEAR" }], "once"],
    ];
    cases.forEach(([raw, reason]) => {
      const read = readPivotFilters(raw, ["Region"]);
      assert.ok(typeof read === "string" && read.includes(reason), `${JSON.stringify(raw)}: ${JSON.stringify(read)}`);
    });
  });
  it("leaves a pivot with unreadable filters out, naming why", () => {
    const { problems } = readPivotTables([{ source: "A1:C9", at: "E1", rows: ["Region"], values: ["Sales"], filters: [{ field: "Region" }] }]);
    assert.deepEqual(problems, ["pivot 1: a field may be in one of rows, columns and filters, once"]);
  });
});

describe("filterLabel and filterKeeps", () => {
  it("labels a filter by what it keeps, as ja-JP Excel does", () => {
    assert.equal(filterLabel({ field: "F", items: [] }), ALL_ITEMS_LABEL);
    assert.equal(filterLabel({ field: "F", items: [2024] }), 2024);
    assert.equal(filterLabel({ field: "F", items: ["a", "b"] }), SEVERAL_ITEMS_LABEL);
  });
  it("keeps every value when no items are named, else those matching an item as GROUPBY keys match", () => {
    assert.equal(filterKeeps({ field: "F", items: [] }, "anything"), true);
    assert.equal(filterKeeps({ field: "F", items: ["East"] }, "EAST"), true);
    assert.equal(filterKeeps({ field: "F", items: [2024] }, 2024), true);
    assert.equal(filterKeeps({ field: "F", items: [2024] }, "2024"), false);
    assert.equal(filterKeeps({ field: "F", items: [true] }, true), true);
    assert.equal(filterKeeps({ field: "F", items: ["East"] }, ""), false);
  });
});

const AT = { row: 1, col: 1 };
const BLOCK_ROWS = 24;
const BLOCK_COLS = 12;

/** A block of sheet P from the anchor. */
const blockOf = (sheet: CellValue[][], top: number): CellValue[][] =>
  Array.from({ length: BLOCK_ROWS }, (_row, row) => Array.from({ length: BLOCK_COLS }, (_col, col) => sheet[top + row]?.[AT.col + col] ?? null));

describe("a pivot with report filters", () => {
  const pivots = [
    {
      source: "Data!A1:E8",
      at: "B2",
      rows: ["Region"],
      values: ["Sales"],
      filters: [{ field: "month", items: ["March"] }, { field: "Salesperson" }],
    },
  ];
  const sheets = pivotSheets({ pivots });
  it("draws each filter's field and label above the table, a blank row between, the table counting only kept rows", () => {
    const drawn = blockOf(calculatedSheet(sheets, "P"), AT.row)
      .slice(0, 7)
      .map((row) => row.slice(0, 2));
    assert.deepEqual(drawn, [
      ["month", "March"],
      ["Salesperson", ALL_ITEMS_LABEL],
      ["", ""],
      ["Region", "Sales"],
      ["North", 21923],
      ["South", 8414],
      ["合計", 30337],
    ]);
  });
  it("lets GETPIVOTDATA read it from any of its cells, a filter field as a pair only when it keeps that one item", () => {
    const readFormulas = [
      '=GETPIVOTDATA("Sales",P!B2)',
      '=GETPIVOTDATA("Sales",P!C7,"Region","north")',
      '=GETPIVOTDATA("Sales",P!B2,"Month","march","Region","North")',
      '=GETPIVOTDATA("Sales",P!B2,"Month","April")',
      '=GETPIVOTDATA("Sales",P!B2,"Salesperson","Davolio")',
      '=GETPIVOTDATA("Sales",P!B2,"Month","March","Month","March")',
    ];
    const answered = calculatedSheet([...sheets, { name: "G", data: [readFormulas.map((v) => ({ v }))] }], "G")[0] ?? [];
    assert.deepEqual(answered.map(String), ["30337", "21923", "21923", "#REF!", "#REF!", "#REF!"]);
  });
  it("draws the empty pivot's shell under its filter rows when they keep no row, and GETPIVOTDATA answers #REF!", () => {
    const none = pivotSheets({ pivots: [{ ...pivots[0], filters: [{ field: "Month", items: ["May"] }] }] });
    assert.deepEqual(
      blockOf(calculatedSheet(none, "P"), AT.row)
        .slice(0, 5)
        .map((row) => row.slice(0, 3).map((cell) => errorCodeOf(cell) ?? cell)),
      [
        ["Month", "May", null],
        ["", "", null],
        ["Region", "Sales", null],
        ["合計", "", null],
        [null, null, null],
      ],
    );
    const totals = ['=GETPIVOTDATA("Sales",P!B2)', '=GETPIVOTDATA("Sales",P!B2,"Region","North")'];
    const answered = calculatedSheet([...none, { name: "G", data: [totals.map((v) => ({ v }))] }], "G")[0] ?? [];
    assert.deepEqual(answered.map(String), ["#REF!", "#REF!"]);
  });
});

// ---- generated: the filtered table is the unfiltered pivot over the kept rows ----

const SEED = Number(process.env["PIVOT_FILTERS_SEED"] ?? Date.now() % 100000);
const RUNS = 30;
const HEADER = SALES[0] ?? [];
const BODY = SALES.slice(1);
const FIELD_ITEMS = (field: string): PivotItem[] => [...new Set(BODY.map((row) => row[HEADER.indexOf(field)] ?? ""))];

interface Case {
  rows: string[];
  columns: string[];
  filters: { field: string; items?: PivotItem[] }[];
}

/** Items to keep: none named, or a non-empty draw, sometimes in another case. */
function itemsDrawn(random: Random, field: string): PivotItem[] | undefined {
  if (random() < 0.3) return undefined;
  const drawn = FIELD_ITEMS(field).filter(() => random() < 0.6);
  const items = drawn.length === 0 ? [pick(random, FIELD_ITEMS(field))] : drawn;
  return items.map((item) => (typeof item === "string" && random() < 0.3 ? item.toUpperCase() : item));
}

const FIELDS = ["Region", "Product", "Month", "Salesperson"];

/** A filter on `field`, its items drawn or left out. */
function filterDrawn(random: Random, field: string): Case["filters"][number] {
  const items = itemsDrawn(random, field);
  return items === undefined ? { field } : { field, items };
}

function generated(random: Random): Case {
  const rowField = pick(random, FIELDS);
  const others = FIELDS.filter((field) => field !== rowField);
  const columns = random() < 0.5 ? [pick(random, others)] : [];
  const free = others.filter((field) => !columns.includes(field));
  const filters = free.filter(() => random() < 0.6).map((field) => filterDrawn(random, field));
  const first = free[0] ?? "Month";
  return { rows: [rowField], columns, filters: filters.length === 0 ? [{ field: first, items: [pick(random, FIELD_ITEMS(first))] }] : filters };
}

/** The source rows every filter keeps. */
const keptBody = (testCase: Case): (string | number | boolean)[][] =>
  BODY.filter((row) => testCase.filters.every(({ field, items }) => filterKeeps({ field, items: items ?? [] }, row[HEADER.indexOf(field)] ?? "")));

const entry = (testCase: Case, withFilters: boolean): Record<string, unknown> => ({
  source: "Data!A1:E40",
  at: "B2",
  rows: testCase.rows,
  columns: testCase.columns,
  values: ["Sales"],
  ...(withFilters ? { filters: testCase.filters } : {}),
});

/** GETPIVOTDATA formulas: the grand total and the first kept row's row item. */
function reads(testCase: Case, kept: (string | number | boolean)[][]): string[] {
  const field = testCase.rows[0] ?? "";
  const item = JSON.stringify(kept[0]?.[HEADER.indexOf(field)] ?? "");
  return [`=GETPIVOTDATA("Sales",P!B2,"${field}",${item})`, ...(testCase.columns.length === 0 ? ['=GETPIVOTDATA("Sales",P!B2)'] : [])];
}

describe(`pivots with generated report filters (PIVOT_FILTERS_SEED=${SEED})`, () => {
  it("draw, below their filter rows, the pivot without filters over the rows they keep, and GETPIVOTDATA reads it alike", () => {
    const random = seededRandom(SEED);
    Array.from({ length: RUNS }, () => generated(random)).forEach((testCase, run) => {
      const kept = keptBody(testCase);
      const label = `run ${run}: ${JSON.stringify(testCase)}`;
      const filtered = pivotSheets({ pivots: [entry(testCase, true)] });
      const plain = pivotSheets({ data: [HEADER, ...kept], pivots: [entry(testCase, false)] });
      const offset = testCase.filters.length + 1;
      assert.deepEqual(blockOf(calculatedSheet(filtered, "P"), AT.row + offset), blockOf(calculatedSheet(plain, "P"), AT.row), label);
      const formulas = reads(testCase, kept);
      const answer = (sheets: typeof plain): CellValue[] => calculatedSheet([...sheets, { name: "G", data: [formulas.map((v) => ({ v }))] }], "G")[0] ?? [];
      assert.deepEqual(answer(filtered), answer(plain), `${label} ${formulas.join(" ")}`);
    });
  });
});
