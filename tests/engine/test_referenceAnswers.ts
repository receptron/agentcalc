// INDEX and XLOOKUP answer references (#890): a function reads `INDEX(A1:A5,0)` or `XLOOKUP(k,D1:D5,E1:E5)` as it
// reads the reference written in its place, and a lookup taken element by element keeps a blank cell it lands
// on as a blank element (COUNT skips it, ISBLANK of it is TRUE, COUNTA counts it). The generated check: over
// sheets of blanks, empty text, numbers, text, logicals and errors, each reader answers alike for the call and
// for the reference worked out here. Rerun with REFERENCE_ANSWERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("INDEX and XLOOKUP answering references, against Excel's recorded answers", () => {
  recordedCases("reference-answers-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

// ---- generated: columns of mixed cells, keys to look up, and readers over each call ----

type Written = string | number | boolean;
const WRITTEN: Written[] = ["", "", "", '=""', 0, 1, 2, -3, 2.5, "a", true, false, "=NA()"];
const ROWS = 5;
const SHEETS = 40;
const FORMULA_COLUMN = 9;
const FORMULA_SPACING = 7;
const MISSING_KEY = 99;
const READERS = ["COUNT", "COUNTA", "COUNTBLANK", "SUM", "AVERAGE", "MIN", "MAX", "ISREF", "ROWS", "COLUMNS", "ISBLANK", "LEN", "AND", "N"];

const seed = Number(process.env.REFERENCE_ANSWERS_SEED ?? Date.now() % 1_000_000);

/** A sheet: columns A and B and E of mixed cells, D distinct keys 1..5 in some order, G1 blank. */
interface GeneratedSheet {
  columns: Record<"A" | "B" | "E", Written[]>;
  keys: number[];
}

const shuffled = (random: Random, items: readonly number[]): number[] =>
  items.reduce<number[]>((order, item) => {
    const at = Math.floor(random() * (order.length + 1));
    return [...order.slice(0, at), item, ...order.slice(at)];
  }, []);

const generatedSheet = (random: Random): GeneratedSheet => ({
  columns: {
    A: Array.from({ length: ROWS }, () => pick(random, WRITTEN)),
    B: Array.from({ length: ROWS }, () => pick(random, WRITTEN)),
    E: Array.from({ length: ROWS }, () => pick(random, WRITTEN)),
  },
  keys: shuffled(
    random,
    Array.from({ length: ROWS }, (_, index) => index + 1),
  ),
});

type MixedColumn = keyof GeneratedSheet["columns"];
const MIXED_COLUMNS: readonly MixedColumn[] = ["A", "B", "E"];
const COLUMN_INDEX: Record<MixedColumn | "D", number> = { A: 0, B: 1, D: 3, E: 4 };
const EMPTY: Written = "";

/** Each formula's answer at its own cell, far enough apart for a spill. */
function answers(sheet: GeneratedSheet, formulas: readonly string[]): CellValue[] {
  const height = formulas.length * FORMULA_SPACING + ROWS;
  const data = Array.from({ length: height }, () => Array.from({ length: FORMULA_COLUMN + 1 }, () => ({ v: EMPTY })));
  const write = (row: number, col: number, written: Written): void => {
    const cell = data[row]?.[col];
    if (cell) cell.v = written;
  };
  MIXED_COLUMNS.forEach((letter) => sheet.columns[letter].forEach((written, row) => write(row, COLUMN_INDEX[letter], written)));
  sheet.keys.forEach((key, row) => write(row, COLUMN_INDEX.D, key));
  formulas.forEach((formula, index) => write(ROWS + index * FORMULA_SPACING, FORMULA_COLUMN, formula));
  const calculated = calculateSheet({ name: "S", data }, undefined, { skipFormatting: true }).data;
  return formulas.map((_, index) => calculated[ROWS + index * FORMULA_SPACING]?.[FORMULA_COLUMN] ?? "");
}

/** A call answering a reference, and that reference worked out from the sheet. */
interface ReferenceCall {
  call: string;
  reference: string;
}

function referenceCalls(sheet: GeneratedSheet, random: Random): ReferenceCall[] {
  const key = pick(random, sheet.keys);
  const row = sheet.keys.indexOf(key) + 1;
  const picked = pick(random, [1, 2, 3, 4, 5]);
  return [
    { call: `INDEX(A1:A${ROWS},0)`, reference: `A1:A${ROWS}` },
    { call: `INDEX(A1:B${ROWS},0,2)`, reference: `B1:B${ROWS}` },
    { call: `INDEX(A1:B${ROWS},${picked},0)`, reference: `A${picked}:B${picked}` },
    { call: `INDEX((A1:A${ROWS},B1:B${ROWS}),0,1,2)`, reference: `B1:B${ROWS}` },
    { call: `XLOOKUP(${key},D1:D${ROWS},E1:E${ROWS})`, reference: `E${row}` },
    { call: `XLOOKUP(${key},D1:D${ROWS},A1:B${ROWS})`, reference: `A${row}:B${row}` },
    { call: `XLOOKUP(${MISSING_KEY},D1:D${ROWS},E1:E${ROWS},INDEX(G1:G2,1))`, reference: "G1" },
    { call: `XLOOKUP(${MISSING_KEY},D1:D${ROWS},E1:E${ROWS},A1:A${ROWS})`, reference: `A1:A${ROWS}` },
  ];
}

const isBlank = (written: Written | undefined): boolean => written === "";
const isNumber = (written: Written | undefined): boolean => typeof written === "number";

/** A lookup taken element by element over three keys, and the cells it lands on. */
function liftedChecks(sheet: GeneratedSheet, random: Random): { formula: string; expected: CellValue }[] {
  const keys = [pick(random, sheet.keys), pick(random, sheet.keys), pick(random, sheet.keys)];
  const landed = keys.map((key) => sheet.columns.E[sheet.keys.indexOf(key)]);
  const lifted = `XLOOKUP({${keys.join(";")}},D1:D${ROWS},E1:E${ROWS})`;
  return [
    { formula: `=COUNT(${lifted})`, expected: landed.filter(isNumber).length },
    { formula: `=COUNTA(${lifted})`, expected: keys.length },
    ...landed.map((written, index) => ({ formula: `=ISBLANK(INDEX(${lifted},${index + 1},1))`, expected: isBlank(written) })),
    { formula: `=ISREF(INDEX(A1:B${ROWS},{${keys[0]}},1))`, expected: false },
    { formula: `=ISREF(INDEX(A1:B${ROWS},${keys[0]},1))`, expected: true },
  ];
}

describe(`INDEX and XLOOKUP over generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each reader answers for the call as for its reference`, () => {
      const pairs = referenceCalls(sheet, random).flatMap(({ call, reference }) =>
        READERS.map((reader) => [`=${reader}(${call})`, `=${reader}(${reference})`]),
      );
      const results = answers(sheet, pairs.flat());
      pairs.forEach(([viaCall], at) => assert.deepEqual(results[at * 2], results[at * 2 + 1], `${viaCall} beside ${JSON.stringify(sheet)}`));
    });
    it(`sheet ${index}: a lifted lookup keeps the blank cells it lands on`, () => {
      const checks = liftedChecks(sheet, random);
      const results = answers(
        sheet,
        checks.map(({ formula }) => formula),
      );
      checks.forEach(({ formula, expected }, at) => assert.deepEqual(results[at], expected, `${formula} beside ${JSON.stringify(sheet)}`));
    });
  });
});
