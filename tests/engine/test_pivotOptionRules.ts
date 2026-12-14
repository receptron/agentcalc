// A pivot's Show Values As and date groups: how they are read, the key a date takes, a share pivot against
// the plain pivot's own totals over generated sources, fields shown against different totals, and GETPIVOTDATA.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import { dateGroupKey } from "../../src/engine/pivotDateKey.ts";
import { calculatedP } from "./pivotWorkbook.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";

const PLACED = { source: "Data!A1:D9", at: "B2" };

const problems = (entry: Record<string, unknown>): string[] => readPivotTables([{ ...PLACED, values: ["Sales"], rows: ["Region"], ...entry }]).problems;

describe("reading showAs and group", () => {
  it("keeps each value field's showAs and each axis field's group in order, a field written as text ungrouped", () => {
    const [pivot] = readPivotTables([
      {
        ...PLACED,
        rows: ["Region", { field: "Date", group: "quarter" }],
        columns: [{ field: "Day", group: "year" }],
        values: ["Sales", { field: "Qty", showAs: "percentOfRowTotal" }],
      },
    ]).pivots;
    assert.deepEqual(pivot?.rows, ["Region", "Date"]);
    assert.deepEqual(pivot?.rowGroups, [null, "quarter"]);
    assert.deepEqual(pivot?.columnGroups, ["year"]);
    assert.deepEqual(pivot?.showAs, [null, "percentOfRowTotal"]);
  });

  it("adds no key when nothing is grouped or shown as a share, so such a pivot is read as before", () => {
    const [pivot] = readPivotTables([
      { ...PLACED, rows: [{ field: "Region" }, { field: "Date", group: null }], values: [{ field: "Sales", showAs: null }] },
    ]).pivots;
    assert.deepEqual(Object.keys(pivot ?? {}).toSorted(), ["anchor", "at", "columns", "filters", "functions", "rows", "source", "values"]);
  });

  it("leaves out, saying why, an unknown group or showAs, and a field entry that is no name", () => {
    assert.deepEqual(problems({ rows: [{ field: "Date", group: "week" }] }), ['pivot 1: a "group" must be one of year, quarter, month']);
    assert.deepEqual(problems({ columns: [{ field: "Date", group: 3 }] }), ['pivot 1: a "group" must be one of year, quarter, month']);
    assert.deepEqual(problems({ values: [{ field: "Sales", showAs: "runningTotal" }] }), [
      'pivot 1: a value\'s "showAs" must be one of percentOfGrandTotal, percentOfColumnTotal, percentOfRowTotal, runningTotalIn, differenceFrom, percentDifferenceFrom',
    ]);
    assert.deepEqual(problems({ rows: [{ group: "year" }] }), ['pivot 1: "rows" must list at least one field name']);
    assert.deepEqual(problems({ columns: [{ field: " " }] }), ['pivot 1: "columns" must be a list of field names']);
  });
});

describe("dateGroupKey", () => {
  it("labels a date serial by its year, quarter or month, a time of day ignored", () => {
    assert.equal(dateGroupKey(45383.75, "year"), 2024);
    assert.equal(dateGroupKey(45383, "quarter"), "2024-Q2");
    assert.equal(dateGroupKey(45382, "quarter"), "2024-Q1");
    assert.equal(dateGroupKey(45383, "month"), "2024-04");
    assert.equal(dateGroupKey(45657, "month"), "2024-12");
  });

  it("keeps a value that is no date serial, and any value with no group", () => {
    assert.equal(dateGroupKey("2024-04-01", "month"), "2024-04-01");
    assert.equal(dateGroupKey("", "year"), "");
    assert.equal(dateGroupKey(true, "year"), true);
    assert.equal(dateGroupKey(-1, "year"), -1);
    assert.equal(dateGroupKey(1e9, "quarter"), 1e9);
    assert.equal(dateGroupKey(45383, null), 45383);
  });
});

const SHARE_SEED = Number(process.env["PIVOT_SHARE_SEED"] ?? 14901);
const TRIALS = 40;
const SHARES = ["percentOfGrandTotal", "percentOfColumnTotal", "percentOfRowTotal"] as const;
const FUNCTIONS = ["SUM", "COUNT", "AVERAGE", "MAX", "MIN"] as const;
const FIRST_SERIAL = 44927;
const SERIAL_SPAN = 1095;
const HEADER = ["Region", "Product", "Date", "Sales"];

function generatedSource(random: Random): (string | number)[][] {
  const length = 3 + Math.floor(random() * 15);
  const row = (): (string | number)[] => [
    pick(random, ["East", "West", "North"]),
    pick(random, ["Tea", "Coffee"]),
    FIRST_SERIAL + Math.floor(random() * SERIAL_SPAN),
    1 + Math.floor(random() * 99),
  ];
  return [HEADER, ...Array.from({ length }, row)];
}

const numberAt = (table: readonly (readonly CellValue[])[], row: number, col: number): number => {
  const value = table[row]?.[col];
  return typeof value === "number" ? value : Number.NaN;
};

/** The share of cell (row, col) of the plain pivot's table: over its bottom row, its last column, or the corner. */
function expectedShare(plain: readonly (readonly CellValue[])[], row: number, col: number, showAs: (typeof SHARES)[number], withColumns: boolean): number {
  const [bottom, right] = [plain.length - 1, (plain[row]?.length ?? 0) - 1];
  const value = numberAt(plain, row, col);
  if (showAs === "percentOfGrandTotal" || (showAs === "percentOfColumnTotal" && !withColumns)) return value / numberAt(plain, bottom, right);
  if (showAs === "percentOfColumnTotal") return value / numberAt(plain, bottom, col);
  return withColumns ? value / numberAt(plain, row, right) : value / value;
}

describe(`a share pivot over generated sources is the plain pivot over its own totals (seed ${SHARE_SEED})`, () => {
  it("holds for every cell, subtotals and grand totals included", () => {
    forTrials(SHARE_SEED, TRIALS, (random) => {
      const data = generatedSource(random);
      const showAs = pick(random, SHARES);
      const columns = random() < 0.6 ? [pick(random, ["Product", { field: "Date", group: "year" }])] : [];
      const rows = [pick(random, ["Region", { field: "Date", group: "quarter" }]), "Product"].filter((field) => !columns.includes(field));
      const plainValue = { field: "Sales", function: pick(random, FUNCTIONS) };
      const pivot = { source: `Data!A1:D${data.length}`, at: "A1", rows, columns };
      const plain = calculatedP({ data, pivots: [{ ...pivot, values: [plainValue] }] });
      const shown = calculatedP({ data, pivots: [{ ...pivot, values: [{ ...plainValue, showAs }] }] });
      const firstBody = columns.length > 0 ? 3 : 1;
      const label = `seed ${SHARE_SEED}: ${JSON.stringify({ pivot, showAs, plainValue, data })}`;
      assert.equal(shown.length, plain.length, label);
      plain.slice(firstBody).forEach((line, offset) =>
        line.slice(rows.length).forEach((cell, index) => {
          const [row, col] = [firstBody + offset, rows.length + index];
          const expected = cell === "" ? "" : expectedShare(plain, row, col, showAs, columns.length > 0);
          const actual = shown[row]?.[col];
          const close = typeof expected === "number" && typeof actual === "number" && Math.abs(actual - expected) <= 1e-12;
          assert.ok(close || actual === expected, `${label} at ${row},${col}: ${String(actual)} vs ${String(expected)}`);
        }),
      );
    });
  });
});

const SOURCE = [
  HEADER,
  ["East", "Tea", 45300, 10],
  ["East", "Coffee", 45400, 20],
  ["West", "Tea", 45300, 30],
  ["West", "Coffee", 45500, 40],
  ["North", "Tea", 45700, 5],
];

describe("value fields shown against different totals", () => {
  it("draws each field as the pivot of that field alone draws it, under every column key and the grand totals", () => {
    const values = [
      { field: "Sales", showAs: "percentOfRowTotal" },
      { field: "Sales", function: "COUNT", showAs: "percentOfColumnTotal" },
      { field: "Sales", function: "MAX" },
    ];
    const pivot = { source: "Data!A1:D6", at: "A1", rows: ["Region"], columns: ["Product"] };
    const together = calculatedP({ data: SOURCE, pivots: [{ ...pivot, values }] });
    values.forEach((value, field) => {
      const alone = calculatedP({ data: SOURCE, pivots: [{ ...pivot, values: [value] }] });
      alone
        .slice(3)
        .forEach((line, offset) =>
          line.slice(1).forEach((cell, key) => assert.equal(together[3 + offset]?.[1 + key * values.length + field], cell, `field ${field}, key ${key}`)),
        );
    });
  });
});

const pivotShowing = (showAs: string): Record<string, unknown> => ({
  source: "Data!A1:D6",
  at: "B4",
  rows: [{ field: "Date", group: "quarter" }],
  columns: ["Product"],
  values: [{ field: "Sales", showAs }],
});
const readThrough = (pivot: Record<string, unknown>, formulas: string[]): CellValue[] =>
  calculatedP({ data: SOURCE, cells: [formulas], pivots: [pivot] })[0] ?? [];
describe("GETPIVOTDATA over a pivot with shares and date groups", () => {
  const FORMULAS = [
    '=GETPIVOTDATA("Sales",$B$4,"Date","2024-Q1","Product","Tea")',
    '=GETPIVOTDATA("Sales",$B$4,"Date","2024-Q2")',
    '=GETPIVOTDATA("Sales",$B$4,"Product","Coffee")',
    '=GETPIVOTDATA("Sales",$B$4)',
  ];

  SHARES.forEach((showAs) => {
    it(`reads a cell by its group's label and answers the share the pivot draws (${showAs})`, () => {
      const drawn = calculatedP({ data: SOURCE, pivots: [{ ...pivotShowing(showAs), at: "A1" }] });
      const quarterRow = (label: string): number => drawn.findIndex((line) => line[0] === label);
      const cells = [drawn[quarterRow("2024-Q1")]?.[2], drawn[quarterRow("2024-Q2")]?.[3], drawn.at(-1)?.[1], drawn.at(-1)?.[3]];
      assert.deepEqual(readThrough(pivotShowing(showAs), FORMULAS).slice(0, FORMULAS.length), cells);
    });
  });

  it("answers what the share is: Tea's first quarter over Tea's total, a quarter's row total over the grand total", () => {
    assert.deepEqual(readThrough(pivotShowing("percentOfColumnTotal"), FORMULAS).slice(0, FORMULAS.length), [40 / 45, 20 / 105, 1, 1]);
  });

  it("finds no cell for a date as written rather than its label", () => {
    assert.equal(errorCodeOf(readThrough(pivotShowing("percentOfGrandTotal"), ['=GETPIVOTDATA("Sales",$B$4,"Date",45300)'])[0]), "#REF!");
  });
});
