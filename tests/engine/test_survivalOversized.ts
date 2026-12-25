// The survival readers keep a reference too large to lay out as its stored cells: KAPLANMEIER, NELSONAALEN,
// LOGRANK.TEST, RMST, CUMINC, GRAY.TEST, COXPH and COXPH.PREDICT each answered #ERROR! on S!A1:XFD262144. A subject
// is a place every column fills, so stored columns answer as the same cells laid out; columns of different lengths
// answer #N/A, then the first error cell (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty, TALL } from "./oversizedSheets.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

type Cell = SheetData["data"][number][number];

// The generated cells sit in the first columns of the first rows, so the reference to those columns over TALL rows
// lays the same cells out in the same reading order as the full-width one keeps them.
const [ROWS, SPAN] = [5, 3];
const SHEET_COLUMNS = 16384;
const huge = (sheet: string): string => `${sheet}!A1:XFD${TALL}`;
const laidOut = (sheet: string): string => `${sheet}!A1:C${TALL}`;

const ERROR_CELLS: Cell[] = [{ v: "=1/0" }, { v: "=NA()" }];
const ERROR_ODDS = 0.02;
const DURATIONS: Cell[] = [1, 2, 2, 3, 5, 8, null, null, "x", -1];
const EVENTS: Cell[] = [0, 1, 1, true, null, null, 2];
const CAUSES: Cell[] = [0, 1, 1, 2, null, null, 1.5];
const GROUPS: Cell[] = ["a", "b", 1, null, { v: '=""' }];
const BASE_SEED = 748;
const SEEDS = 30;

const sheetOf = (random: Random, name: string, cells: readonly Cell[]): SheetData => ({
  name,
  data: Array.from({ length: ROWS }, () => Array.from({ length: SPAN }, () => (random() < ERROR_ODDS ? pick(random, ERROR_CELLS) : pick(random, cells)))),
});

// Each formula over the columns D (durations), E (events), C (causes) and G (groups), `@` standing for a sheet's name.
const FORMULAS = [
  "KAPLANMEIER(@D,@E)",
  'KAPLANMEIER(@D,@E,TRUE,"median")',
  "NELSONAALEN(@D,@E,FALSE,FALSE)",
  "LOGRANK.TEST(@D,@E,@G)",
  "RMST(@D,@E,4,@G,TRUE)",
  "CUMINC(@D,@C,1,@G)",
  "GRAY.TEST(@D,@C,@G,2)",
];

const written = (formula: string, reference: (sheet: string) => string): string =>
  `=TEXTJOIN(",",FALSE,${formula.replaceAll(/@([DECG])/g, (_, sheet: string) => reference(sheet))})`;

/** Each survival reader over stored columns beside the same cells laid out. */
function storedAndLaidOut(random: Random, where: string): void {
  const sheets = [sheetOf(random, "D", DURATIONS), sheetOf(random, "E", EVENTS), sheetOf(random, "C", CAUSES), sheetOf(random, "G", GROUPS)];
  const answers = valuesOn(
    sheets,
    FORMULAS.flatMap((formula) => [written(formula, huge), written(formula, laidOut)]),
  );
  FORMULAS.forEach((formula, at) => assert.deepEqual(answers[2 * at], answers[2 * at + 1], `${where} ${formula}`));
}

describe("the survival readers on a reference too large to lay out, on an empty sheet (part of #748)", () => {
  it("answers #N/A beside a column of another length", () => {
    [
      "=KAPLANMEIER(@,{1;2})",
      "=NELSONAALEN({1;2},@)",
      "=LOGRANK.TEST({1;2},{1;0},@)",
      "=RMST(@,{1;0},3)",
      "=RMST({1;2},{1;0},3,@)",
      "=CUMINC(@,{1;0})",
      "=GRAY.TEST({1;2},{1;0},@)",
      "=COXPH(@,{1;0},{1;2})",
      "=COXPH({1;2},{1;0},@)",
      "=COXPH.PREDICT(@,{1;0},{1;2},{1})",
    ].forEach((formula) => assert.deepEqual(onEmpty(formula), NA_ERROR.code, formula));
  });

  it("reads no subject from blank columns", () => {
    assert.deepEqual(onEmpty('=KAPLANMEIER(@,@,FALSE,"median")'), NA_ERROR.code);
    assert.deepEqual(onEmpty("=ROWS(KAPLANMEIER(@,@))"), 1);
    assert.deepEqual(onEmpty("=ROWS(CUMINC(@,@,1,@,TRUE))"), 1);
    assert.deepEqual(onEmpty("=COXPH(@,@,{1})"), NA_ERROR.code);
  });
});

describe("the survival readers on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored columns read as the same cells laid out, so it is checked over generated columns rather
  // than listed case by case.
  it("answer generated stored columns as the same cells laid out", () => {
    runSeededChecks(BASE_SEED, SEEDS, [storedAndLaidOut]);
  });

  it("answers a stored column's first error cell, past a header's", () => {
    const durations: SheetData = { name: "D", data: [[{ v: "=1/0" }], [{ v: "=NA()" }]] };
    const events: SheetData = { name: "E", data: [[1], [1]] };
    assert.deepEqual(answerOn([durations, events], `=KAPLANMEIER(${huge("D")},${huge("E")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn([durations, events], `=KAPLANMEIER(${huge("D")},${huge("E")},TRUE)`), NA_ERROR.code);
  });

  // Covariates too large to lay out hold a subject only on a row they fill across their full width.
  it("answers COXPH's stored covariates without a full row, and #NUM! for one", () => {
    const columnRow = (values: readonly number[]): Cell[][] => values.map((value) => [value]);
    const data: SheetData = {
      name: "D",
      data: [
        [2, 1, 0.5],
        [1, 1, 3],
        [3, 0, 1],
      ],
    };
    const fullRow: SheetData = { name: "X", data: [Array.from({ length: SHEET_COLUMNS }, (_, at) => at % 2)] };
    const sheets = [data, fullRow, { name: "Y", data: columnRow([1, 2, 3]) }];
    assert.deepEqual(answerOn(sheets, `=COXPH(D!A1:A${TALL},D!B1:B${TALL},${huge("D")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=COXPH(Y!A1:A${TALL},Y!A1:A${TALL},${huge("X")})`), NUM_ERROR.code);
  });
});
