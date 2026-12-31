// SUBTOTAL 101–111 and AGGREGATE's odd options over a sheet that hides rows, as Microsoft documents them:
// they leave the hidden rows out, SUBTOTAL 1–11 and the even options keep rows hidden by hand, and a
// hidden column is never left out. The generated cases compare each against the same function over the
// sheet with the hidden rows' cells cleared, which is what leaving them out means.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { isRowHiddenIn, rowHidingReader, rowHidingRunEndReader } from "../../src/engine/hiddenRows.ts";
import type { CellValue, RowSpan, SheetData } from "../../src/engine/types.ts";
import { AGGREGATE_FUNCTIONS, AGGREGATE_OPTIONS, columnA, generatedValue, LONGEST } from "./hiddenRowColumns.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const sheetOf = (name: string, column: CellValue[], hiddenRows?: RowSpan[]): SheetData => ({
  name,
  data: column.map((v) => [{ v: typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : String(v) }]),
  ...(hiddenRows === undefined ? {} : { hiddenRows }),
});

describe("isRowHiddenIn", () => {
  it("finds a row inside a span, both ends included, and none without spans", () => {
    const spans = [
      { first: 2, last: 4 },
      { first: 9, last: 9 },
    ];
    assert.deepEqual(
      [1, 2, 3, 4, 5, 9, 10].map((row) => isRowHiddenIn(spans, row)),
      [false, true, true, true, false, true, false],
    );
    assert.equal(isRowHiddenIn(undefined, 0), false);
    assert.equal(isRowHiddenIn([], 0), false);
  });
});

const named = (written: string): string => (written.toLowerCase() === "my data" ? "My Data" : written);

describe("rowHidingReader", () => {
  const own = { ...sheetOf("S", [1, 2, 3], [{ first: 1, last: 1 }]), filteredRows: [{ first: 1, last: 2 }] };
  const data = sheetOf("My Data", [1, 2, 3], [{ first: 0, last: 0 }]);
  const hiding = rowHidingReader(own, [own, data], named);

  it("reads the own sheet's rows, $ signs and all, and another sheet's by its name in any case", () => {
    assert.deepEqual(["A1", "A2", "$B$3", "'My Data'!A1", "'my data'!A2", "S!A3"].map(hiding), [
      "shown",
      "filtered",
      "filtered",
      "hidden",
      "shown",
      "filtered",
    ]);
  });

  it("calls a row both hidden by hand and filtered out filtered", () => {
    assert.equal(hiding("A2"), "filtered");
    assert.equal(rowHidingReader(sheetOf("T", [1, 2], [{ first: 1, last: 1 }]), [], named)("A2"), "hidden");
  });

  it("hides nothing on a sheet no one has, and reads no row from what is no cell", () => {
    assert.deepEqual(["Other!A2", "A2:A3", "Name", ""].map(hiding), ["shown", "shown", "shown", "shown"]);
  });

  it("takes the rows of the own sheet's namesake when the own sheet is given as its cells alone", () => {
    const bare = { name: "S", data: own.data };
    assert.deepEqual(["A1", "A2"].map(rowHidingReader(bare, [own, data], named)), ["shown", "filtered"]);
  });
});

describe("rowHidingRunEndReader", () => {
  const own = { ...sheetOf("S", [1, 2, 3], [{ first: 1, last: 4 }]), filteredRows: [{ first: 2, last: 2 }] };
  const data = sheetOf("My Data", [1, 2, 3], [{ first: 3, last: 5 }]);
  const runEnd = rowHidingRunEndReader(own, [own, data], named);

  it("ends a run of rows where their hiding changes, a filtered row's at its filter span", () => {
    assert.deepEqual(["A1", "B2", "A3", "A4", "A7"].map(runEnd), [0, 1, 2, 4, Infinity]);
  });

  it("reads another sheet's spans by its name, none on a sheet no one has, and no run from what is no cell", () => {
    assert.deepEqual(["'my data'!A1", "'My Data'!A5", "Other!A2", "Name"].map(runEnd), [2, 5, Infinity, 0]);
  });
});

describe("SUBTOTAL and AGGREGATE over hidden rows", () => {
  const values: CellValue[] = [10, 20, 30, 40];
  const hidden = [
    { first: 1, last: 1 },
    { first: 3, last: 3 },
  ];

  it("leaves hidden rows out with 101–111 and keeps them with 1–11", () => {
    const answers = columnA([sheetOf("S", [...values, "=SUBTOTAL(109,A1:A4)", "=SUBTOTAL(9,A1:A4)", "=SUBTOTAL(102,A1:A4)", "=SUBTOTAL(101,A1:A4)"], hidden)]);
    assert.deepEqual(answers.slice(4), [40, 100, 2, 20]);
  });

  it("leaves hidden rows out with AGGREGATE options 1, 3, 5 and 7, in its array form too", () => {
    const formulas = [1, 3, 5, 7, 0, 2, 4, 6].map((option) => `=AGGREGATE(9,${option},A1:A4)`);
    const answers = columnA([sheetOf("S", [...values, ...formulas, "=AGGREGATE(14,5,A1:A4,1)", "=AGGREGATE(14,4,A1:A4,1)"], hidden)]);
    assert.deepEqual(answers.slice(4), [40, 40, 40, 40, 100, 100, 100, 100, 30, 40]);
  });

  it("counts a row hidden by hand with SUBTOTAL 9, as Excel recorded it (IronCalc tables.xlsx, sheet Hidden, B10)", () => {
    const answers = columnA([sheetOf("S", ["", 2, 4, 2, 34, "=SUBTOTAL(9,A2:A5)", "=SUBTOTAL(109,A2:A5)"], [{ first: 2, last: 2 }])]);
    assert.deepEqual(answers.slice(5), [42, 38]);
  });

  it("reads the hidden rows of the sheet a reference names", () => {
    const answers = columnA([sheetOf("S", ["=SUBTOTAL(109,Data!A1:A4)", "=SUBTOTAL(9,Data!A1:A4)"]), sheetOf("Data", values, hidden)]);
    assert.deepEqual(answers, [40, 100]);
  });

  it("leaves no hidden column out: a row across hidden and shown columns counts whole", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: 1 }, { v: 2 }, { v: 3 }], [{ v: "=SUBTOTAL(109,A1:C1)" }]] };
    assert.equal(new SpreadsheetEngine().calculateWorkbook([sheet])[0]?.data[1]?.[0], 6);
  });

  it("reads its own cell on a hidden row still, so a reference to itself stays circular", () => {
    const calculated = new SpreadsheetEngine().calculate(sheetOf("S", [5, "=SUBTOTAL(109,A1:A2)"], [{ first: 1, last: 1 }]));
    assert.equal(
      calculated.errors.some((error) => error.type === "circular"),
      true,
    );
  });
});

// Generated: a column of numbers, blanks and text with some rows hidden, totalled every way.
const SUBTOTAL_FUNCTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const CASES = 120;
const HIDE_CHANCE = 0.35;

interface GeneratedColumn {
  values: CellValue[];
  hiddenRows: RowSpan[];
}

function generatedColumn(random: Random): GeneratedColumn {
  const values = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => generatedValue(random));
  const hiddenRows = values.flatMap((_, row) => (random() < HIDE_CHANCE ? [{ first: row, last: row }] : []));
  return { values, hiddenRows };
}

/** The answers of `formulas` written below `values`, with `hiddenRows` hidden. */
function answersBelow(values: CellValue[], hiddenRows: RowSpan[], formulas: string[]): CellValue[] {
  return columnA([sheetOf("S", [...values, ...formulas], hiddenRows)]).slice(values.length);
}

const cleared = ({ values, hiddenRows }: GeneratedColumn): CellValue[] => values.map((value, row) => (isRowHiddenIn(hiddenRows, row) ? "" : value));

/** Runs `check` over the generated columns of `seed`, with the range they fill and a label naming the case. */
function forEachGenerated(seed: number, check: (column: GeneratedColumn, range: string, label: string, random: Random) => void): void {
  const random = seededRandom(seed);
  Array.from({ length: CASES }).forEach((_, index) => {
    const column = generatedColumn(random);
    check(column, `A1:A${column.values.length}`, `seed ${seed} case ${index}: ${JSON.stringify(column)}`, random);
  });
}

describe("generated: leaving hidden rows out is the total over the rows left", () => {
  it("SUBTOTAL 101–111 equals 1–11 with the hidden cells cleared, and 1–11 ignore hiding", () => {
    forEachGenerated(1101, (column, range, label) => {
      const skipping = answersBelow(
        column.values,
        column.hiddenRows,
        SUBTOTAL_FUNCTIONS.map((fn) => `=SUBTOTAL(${fn + 100},${range})`),
      );
      const keeping = answersBelow(
        column.values,
        column.hiddenRows,
        SUBTOTAL_FUNCTIONS.map((fn) => `=SUBTOTAL(${fn},${range})`),
      );
      const overShown = answersBelow(
        cleared(column),
        [],
        SUBTOTAL_FUNCTIONS.map((fn) => `=SUBTOTAL(${fn},${range})`),
      );
      const overAll = answersBelow(
        column.values,
        [],
        SUBTOTAL_FUNCTIONS.map((fn) => `=SUBTOTAL(${fn},${range})`),
      );
      assert.deepEqual(skipping, overShown, label);
      assert.deepEqual(keeping, overAll, label);
    });
  });

  it("AGGREGATE with an odd option equals the option below it with the hidden cells cleared, and even options ignore hiding", () => {
    forEachGenerated(1102, (column, range, label, random) => {
      const option = pick(random, AGGREGATE_OPTIONS);
      const formulas = (opt: number): string[] => [...AGGREGATE_FUNCTIONS.map((fn) => `=AGGREGATE(${fn},${opt},${range})`), `=AGGREGATE(14,${opt},${range},1)`];
      const asked = answersBelow(column.values, column.hiddenRows, formulas(option));
      const expected = option % 2 === 1 ? answersBelow(cleared(column), [], formulas(option - 1)) : answersBelow(column.values, [], formulas(option));
      assert.deepEqual(asked, expected, `${label} option ${option}`);
    });
  });
});
