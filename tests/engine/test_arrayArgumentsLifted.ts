// An array given where a function takes one value beside a list (a guess, a rate, an x, a field, a k, a
// size) answers element by element, as Excel does: `LARGE(A1:A9,{1,2})`, `IRR(A1:A3,{0.1,0.2})`. A
// CHOOSECOLS/CHOOSEROWS index array picks each of its numbers. Excel's recorded answers are in
// tests/engine/fixtures/array-arguments-lifted-excel.json. The generated check: each element of a lifted
// call is the call with that element in its place. Rerun with ARRAY_ARGUMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SHEET: StoredCellValue[][] = [
  ["Name", "Sales", "Qty", "", "Sales", "", "", 1, 2],
  ["a", 10, 3, "", ">0", "", "", 3, "x"],
  ["b", 20, 5, "", "", "", "", 0.25, 0.5],
  ["c", 30, 7],
  ["d", 40, 2],
  ["e", 25, 9],
];
const FORMULA_ROW = 8;
const READ_SIZE = 8;

/** The cells `formula` answers into, written below SHEET, trimmed to the filled ones. */
function answerOf(formula: string): CellValue[][] {
  const rows = [...SHEET, ...Array.from({ length: FORMULA_ROW + READ_SIZE - SHEET.length }, (): StoredCellValue[] => [])];
  const data = rows.map((row, index) => (index === FORMULA_ROW ? [formula] : row).map((value) => ({ v: value })));
  const calculated = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data ?? [];
  const grid = calculated.slice(FORMULA_ROW, FORMULA_ROW + READ_SIZE).map((row) => row.slice(0, READ_SIZE));
  return trimmed(grid);
}

function trimmed(grid: CellValue[][]): CellValue[][] {
  const filled = grid.flatMap((row, r) => row.flatMap((value, c) => (value === "" || value === null ? [] : [[r, c]])));
  const rows = Math.max(1, ...filled.map(([r = 0]) => r + 1));
  const columns = Math.max(1, ...filled.map(([, c = 0]) => c + 1));
  return grid.slice(0, rows).map((row) => Array.from({ length: columns }, (_, c) => row[c] ?? ""));
}

describe("Excel's recorded answers", () => {
  recordedCases("array-arguments-lifted-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("element by element", () => {
  it("answers one value per element, in the array's shape", () => {
    assert.deepEqual(answerOf("=LARGE(B2:B6,{1,2})"), [[40, 30]]);
    assert.deepEqual(answerOf("=SMALL(B2:B6,{1;2})"), [[10], [20]]);
    assert.deepEqual(answerOf("=SEQUENCE({2,3})"), [[1, 1]]);
    assert.deepEqual(answerOf("=DSUM(A1:C6,{2,3},E1:E2)"), [[125, 26]]);
  });

  it("pads a shorter array with #N/A", () => {
    assert.deepEqual(answerOf("=MIRR({-1000,500,700},{0.1,0.1},{0.1,0.1,0.1})")[0]?.[2], "#N/A");
  });

  it("reads a D-function field given a reference as one field", () => {
    assert.deepEqual(answerOf("=DSUM(A1:C6,B1:C1,E1:E2)"), [["#VALUE!"]]);
  });

  it("picks each number of a CHOOSECOLS/CHOOSEROWS index array, and refuses a two-dimensional one", () => {
    assert.deepEqual(answerOf("=CHOOSECOLS({1,2,3},{-1;1},2)"), [[3, 1, 2]]);
    assert.deepEqual(answerOf("=CHOOSEROWS({1;2;3},H1:H2)"), [[1], [3]]);
    assert.deepEqual(answerOf("=CHOOSECOLS({1,2,3},{1,2;3,1})"), [["#VALUE!"]]);
  });
});

/** A call with its lifted places: each place's written form, a single value or an array of them. */
interface Form {
  text: string;
  cells: string[][];
}
interface Template {
  name: string;
  args: readonly (string | readonly string[])[];
}

const scalar = (value: string): Form => ({ text: value, cells: [[value]] });
const constant = (cells: string[][]): Form => ({ text: `{${cells.map((row) => row.join(",")).join(";")}}`, cells });
const isPool = (arg: string | readonly string[]): arg is readonly string[] => Array.isArray(arg);

const TEMPLATES: Template[] = [
  ...["LARGE", "SMALL"].map((name) => ({ name, args: ["B2:B6", ["1", "2", "3", "0", "9", '"a"', "TRUE"]] })),
  ...["PERCENTILE", "PERCENTILE.EXC", "QUARTILE.INC", "QUARTILE.EXC", "TRIMMEAN"].map((name) => ({ name, args: ["B2:B6", ["0", "0.25", "1", "1.5", "2"]] })),
  ...["PERCENTRANK", "PERCENTRANK.INC", "PERCENTRANK.EXC"].map((name) => ({ name, args: ["B2:B6", ["10", "22", "40", "5", '"a"'], ["1", "2", "0", "3.7"]] })),
  {
    name: "SEQUENCE",
    args: [
      ["2", "1", "0"],
      ["2", "1"],
      ["10", "1"],
      ["5", "-1"],
    ],
  },
  { name: "IRR", args: ["{-100;60;60}", ["0.15", "0.1", '"a"']] },
  { name: "MIRR", args: ["{-1000,500,700}", ["0.1", "0.05", "-1"], ["0.1", "0.2"]] },
  { name: "XNPV", args: [["0.2", "0.1", "-1"], "{-6330.59;3480.01;1130.15}", "{44205;45070;46123}"] },
  { name: "FORECAST.LINEAR", args: [["3", "7", '"a"'], "{2;4;5;4;5}", "{1;2;3;4;5}"] },
  { name: "LINEST", args: ["{2;4;8;16}", "{1;2;3;4}", ["TRUE", "FALSE"], ["TRUE", "FALSE"]] },
  { name: "TREND", args: ["{2;4;8}", "{1;2;3}", "{4;5}", ["TRUE", "FALSE"]] },
  ...["DSUM", "DCOUNTA", "DMAX", "DGET"].map((name) => ({ name, args: ["A1:C6", ["2", '"Sales"', "3", '"x"'], "E1:E2"] })),
];

/** One of a place's written forms: one of its values, or a row, a column or a table of them. */
function formOf(random: Random, pool: readonly string[]): Form {
  const value = (): string => pick(random, pool);
  const shapes: (() => Form)[] = [
    () => scalar(value()),
    () => constant([[value(), value()]]),
    () => constant([[value()], [value()], [value()]]),
    () =>
      constant([
        [value(), value()],
        [value(), value()],
      ]),
  ];
  return pick(random, shapes)();
}

const written = (name: string, forms: readonly Form[]): string => `=${name}(${forms.map(({ text }) => text).join(",")})`;
const lengthAlong = (forms: readonly Form[], size: (form: Form) => number): number => Math.max(...forms.map(size));
const PAST_THE_END = "#N/A";
const elementIndex = (index: number, size: number): number => (size === 1 ? 0 : index < size ? index : -1);

/** The element-by-element answer: each element the call with each array's element there. Past the end of a
 *  shorter array the call is given #N/A in that place, as Excel gives it: its recorded
 *  `COUNTIFS(C1:C2,{1;2},C1:C2,{"<>x";"<>x";"<>x"})` counts C2's #N/A in the third element. */
function elementwise(name: string, forms: readonly Form[]): CellValue[][] {
  const rows = lengthAlong(forms, ({ cells }) => cells.length);
  const columns = lengthAlong(forms, ({ cells }) => cells[0]?.length ?? 1);
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, col) => elementAt(name, forms, row, col)));
}

function elementAt(name: string, forms: readonly Form[], row: number, col: number): CellValue {
  const pieces = forms.map(({ cells }) => {
    const [r, c] = [elementIndex(row, cells.length), elementIndex(col, cells[0]?.length ?? 1)];
    return scalar(r < 0 || c < 0 ? PAST_THE_END : (cells[r]?.[c] ?? PAST_THE_END));
  });
  return answerOf(written(name, pieces))[0]?.[0] ?? "";
}

const CALLS = 120;
const seed = Number(process.env["ARRAY_ARGUMENT_SEED"] ?? Date.now() % 1_000_000);

describe(`each element is the call with that element in its place (seed ${seed})`, () => {
  it("for generated calls", () => {
    const random = seededRandom(seed);
    Array.from({ length: CALLS }).forEach(() => {
      const { name, args } = pick(random, TEMPLATES);
      const forms = args.map((arg) => (isPool(arg) ? formOf(random, arg) : scalar(arg)));
      const formula = written(name, forms);
      const isOneValue = forms.every(({ cells }) => cells.length === 1 && cells[0]?.length === 1);
      if (isOneValue) return;
      assert.deepEqual(answerOf(formula), elementwise(name, forms), `seed ${seed}: ${formula}`);
    });
  });
});
