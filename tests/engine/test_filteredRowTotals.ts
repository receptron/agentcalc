// SUBTOTAL and AGGREGATE over rows a filter hides, as Microsoft documents them: every SUBTOTAL leaves a filtered row
// out, 101–111 a row hidden by hand too, and AGGREGATE both only with its odd options. A reference reached through
// OFFSET, INDIRECT or a union is cut like a written one. The generated cases compare each against the same function
// over the column with the left-out cells cleared, and the called reference against the written one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { isRowHiddenIn } from "../../src/engine/hiddenRows.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, RowSpan, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

interface Hiding {
  hiddenRows?: RowSpan[];
  filteredRows?: RowSpan[];
}

const sheetOf = (name: string, column: CellValue[], hiding: Hiding = {}): SheetData => ({
  name,
  data: column.map((v) => [{ v: typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : String(v) }]),
  ...hiding,
});

const columnA = (sheets: SheetData[]): CellValue[] => (new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data ?? []).map((row) => row[0] ?? "");

const errorCode = (value: CellValue): CellValue | string => (isSpreadsheetErrorValue(value) ? value.code : value);

const rowsAt = (...rows: number[]): RowSpan[] => rows.map((row) => ({ first: row, last: row }));

describe("SUBTOTAL and AGGREGATE over filtered rows", () => {
  const values: CellValue[] = [10, 20, 30, 40];

  it("leaves filtered rows out with 1–11 as well as 101–111", () => {
    const answers = columnA([
      sheetOf("S", [...values, "=SUBTOTAL(9,A1:A4)", "=SUBTOTAL(109,A1:A4)", "=SUBTOTAL(2,A1:A4)", "=SUBTOTAL(101,A1:A4)"], { filteredRows: rowsAt(1, 3) }),
    ]);
    assert.deepEqual(answers.slice(4), [40, 40, 2, 20]);
  });

  it("leaves a row hidden by hand out with 101–111 alone, beside a filtered one", () => {
    const answers = columnA([sheetOf("S", [...values, "=SUBTOTAL(9,A1:A4)", "=SUBTOTAL(109,A1:A4)"], { hiddenRows: rowsAt(0), filteredRows: rowsAt(3) })]);
    assert.deepEqual(answers.slice(4), [60, 50]);
  });

  it("leaves filtered rows out with AGGREGATE's odd options alone, in its array form too", () => {
    const formulas = [1, 3, 5, 7, 0, 2, 4, 6].map((option) => `=AGGREGATE(9,${option},A1:A4)`);
    const answers = columnA([sheetOf("S", [...values, ...formulas, "=AGGREGATE(14,5,A1:A4,1)", "=AGGREGATE(14,4,A1:A4,1)"], { filteredRows: rowsAt(1, 3) })]);
    assert.deepEqual(answers.slice(4), [40, 40, 40, 40, 100, 100, 100, 100, 30, 40]);
  });

  it("reads the filtered rows of the sheet a reference names", () => {
    const answers = columnA([sheetOf("S", ["=SUBTOTAL(9,Data!A1:A4)", "=SUM(Data!A1:A4)"]), sheetOf("Data", values, { filteredRows: rowsAt(0) })]);
    assert.deepEqual(answers, [90, 100]);
  });

  it("leaves filtered rows out of nothing but SUBTOTAL and AGGREGATE", () => {
    const answers = columnA([sheetOf("S", [...values, "=SUM(A1:A4)", "=COUNT(A1:A4)", '=SUMIF(A1:A4,">0")'], { filteredRows: rowsAt(1, 3) })]);
    assert.deepEqual(answers.slice(4), [100, 4, 100]);
  });
});

describe("SUBTOTAL and AGGREGATE over a reference reached through a call", () => {
  const values: CellValue[] = [10, 20, 30, 40];

  it("leaves hidden and filtered rows out of OFFSET, INDIRECT and a union as out of the written range", () => {
    const formulas = [
      "=SUBTOTAL(109,OFFSET(A1,0,0,4,1))",
      '=SUBTOTAL(109,INDIRECT("A1:A4"))',
      "=SUBTOTAL(109,OFFSET(A1,0,0):OFFSET(A1,3,0))",
      "=SUBTOTAL(9,OFFSET(A1,0,0,4,1))",
      "=AGGREGATE(9,5,OFFSET(A1,0,0,4,1))",
      "=AGGREGATE(9,4,OFFSET(A1,0,0,4,1))",
    ];
    const answers = columnA([sheetOf("S", [...values, ...formulas], { hiddenRows: rowsAt(0), filteredRows: rowsAt(2) })]);
    assert.deepEqual(answers.slice(4), [60, 60, 60, 70, 60, 100]);
  });

  it("leaves a nested total out of a range reached through OFFSET, as Excel recorded it (IronCalc tables.xlsx, sheet filters, B11)", () => {
    const answers = columnA([sheetOf("S", [5, 6, "=SUBTOTAL(9,A1:A2)", "=SUBTOTAL(9,OFFSET(A1,0,0,3,1))", "=SUM(OFFSET(A1,0,0,3,1))"])]);
    assert.deepEqual(answers.slice(3), [11, 22]);
  });

  it("leaves error cells out of a range reached through OFFSET with AGGREGATE option 6, and keeps them with option 4", () => {
    const answers = columnA([sheetOf("S", [1, "=1/0", 3, "=AGGREGATE(9,6,OFFSET(A1,0,0,3,1))", "=AGGREGATE(9,4,OFFSET(A1,0,0,3,1))"])]);
    assert.deepEqual(answers.slice(3).map(errorCode), [4, "#DIV/0!"]);
  });

  it("hands on what reads as no reference as before: a calculated range counts whole, AGGREGATE 1–13 refuses it, a bad INDIRECT is #REF!", () => {
    const answers = columnA([
      sheetOf("S", [...values, "=SUBTOTAL(9,A1:A4*2)", "=AGGREGATE(9,6,A1:A4*2)", '=SUBTOTAL(9,INDIRECT("nowhere"))'], { filteredRows: rowsAt(0) }),
    ]);
    assert.deepEqual(answers.slice(4).map(errorCode), [200, "#VALUE!", "#REF!"]);
  });
});

// Generated: a column of numbers, blanks and text with some rows hidden by hand and some filtered, totalled every way.
const FUNCTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AGGREGATE_FUNCTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const AGGREGATE_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7];
const CASES = 100;
const LONGEST = 12;
const SPREAD = 200;
const HIDE_CHANCE = 0.25;
const FILTER_CHANCE = 0.3;

const generatedValue = (random: Random): CellValue => {
  const roll = random();
  return roll < 0.7 ? Math.round(random() * SPREAD) - SPREAD / 2 : roll < 0.85 ? "" : pick(random, ["x", "TRUE", "n/a"]);
};

interface GeneratedColumn {
  values: CellValue[];
  hiddenRows: RowSpan[];
  filteredRows: RowSpan[];
}

function generatedColumn(random: Random): GeneratedColumn {
  const values = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => generatedValue(random));
  const chosen = (chance: number): RowSpan[] => rowsAt(...values.flatMap((_, row) => (random() < chance ? [row] : [])));
  return { values, hiddenRows: chosen(HIDE_CHANCE), filteredRows: chosen(FILTER_CHANCE) };
}

/** The answers of `formulas` written below `values`, the rows hidden as `hiding` says. */
const answersBelow = (values: CellValue[], hiding: Hiding, formulas: string[]): CellValue[] => columnA([sheetOf("F", formulas), sheetOf("S", values, hiding)]);

/** `column`'s values with the cells on rows `leftOut` cleared. */
const cleared = (column: GeneratedColumn, leftOut: (row: number) => boolean): CellValue[] => column.values.map((value, row) => (leftOut(row) ? "" : value));

const hidingOf = ({ hiddenRows, filteredRows }: GeneratedColumn): Hiding => ({ hiddenRows, filteredRows });

function forEachGenerated(seed: number, check: (column: GeneratedColumn, label: string, random: Random) => void): void {
  const random = seededRandom(seed);
  Array.from({ length: CASES }).forEach((_, index) => {
    const column = generatedColumn(random);
    check(column, `seed ${seed} case ${index}: ${JSON.stringify(column)}`, random);
  });
}

describe("generated: leaving filtered rows out is the total over the rows left", () => {
  const range = (column: GeneratedColumn): string => `S!A1:A${column.values.length}`;
  const offset = (column: GeneratedColumn): string => `OFFSET(S!A1,0,0,${column.values.length},1)`;

  it("SUBTOTAL 1–11 equals itself with the filtered cells cleared, and 101–111 with the hidden ones cleared too", () => {
    forEachGenerated(1315, (column, label) => {
      const filtered = (row: number): boolean => isRowHiddenIn(column.filteredRows, row);
      const either = (row: number): boolean => filtered(row) || isRowHiddenIn(column.hiddenRows, row);
      const totals = (offsetBy: number, ref: string): string[] => FUNCTIONS.map((fn) => `=SUBTOTAL(${fn + offsetBy},${ref})`);
      assert.deepEqual(
        answersBelow(column.values, hidingOf(column), totals(0, range(column))),
        answersBelow(cleared(column, filtered), {}, totals(0, range(column))),
        label,
      );
      assert.deepEqual(
        answersBelow(column.values, hidingOf(column), totals(100, range(column))),
        answersBelow(cleared(column, either), {}, totals(0, range(column))),
        label,
      );
    });
  });

  it("AGGREGATE with an odd option equals the option below it with hidden and filtered cells cleared, and even options keep both", () => {
    forEachGenerated(1316, (column, label, random) => {
      const option = pick(random, AGGREGATE_OPTIONS);
      const either = (row: number): boolean => isRowHiddenIn(column.filteredRows, row) || isRowHiddenIn(column.hiddenRows, row);
      const formulas = (opt: number): string[] => [
        ...AGGREGATE_FUNCTIONS.map((fn) => `=AGGREGATE(${fn},${opt},${range(column)})`),
        `=AGGREGATE(14,${opt},${range(column)},1)`,
      ];
      const asked = answersBelow(column.values, hidingOf(column), formulas(option));
      const expected = option % 2 === 1 ? answersBelow(cleared(column, either), {}, formulas(option - 1)) : answersBelow(column.values, {}, formulas(option));
      assert.deepEqual(asked, expected, `${label} option ${option}`);
    });
  });

  it("a range reached through OFFSET answers what the written range does", () => {
    forEachGenerated(1317, (column, label, random) => {
      const fn = pick(random, [...FUNCTIONS, ...FUNCTIONS.map((each) => each + 100)]);
      const option = pick(random, AGGREGATE_OPTIONS);
      const formulas = (ref: string): string[] => [`=SUBTOTAL(${fn},${ref})`, `=AGGREGATE(9,${option},${ref})`];
      assert.deepEqual(
        answersBelow(column.values, hidingOf(column), formulas(offset(column))),
        answersBelow(column.values, hidingOf(column), formulas(range(column))),
        `${label} ${fn} ${option}`,
      );
    });
  });
});
