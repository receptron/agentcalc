// CUMCOUNT's keys and the series functions' `by` keys (CUMSUM, FILLNA, SHIFT, RANKS, DIFF and their kin) keep a
// reference too large to lay out as its stored cells, and so do CORREL.CI's two sides: each answered #ERROR! on
// S!A1:XFD262144. Keys group as the same cells laid out would; the first error in the keys' reading order answers,
// after the shape check (#722).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty, TALL } from "./oversizedSheets.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

// A full-width reference too large to lay out, and one as tall as the sheet.
const ROWS_K = `K!A1:XFD${TALL}`;
const SHEET_ROWS = 1048576;
const COLUMNS_K = `K!A1:FF${SHEET_ROWS}`;
const COLUMNS = 162;

// Keys in K: rows 1 and 3 share "a" in column B (text compares without regard to case); rows 2 and 5 each hold 1, in
// columns D and A, so their keys differ only by where the 1 is.
const keys: SheetData = { name: "K", data: [[null, "a"], [null, null, null, 1], [null, "A"], [], [1]] };

const joined = (formula: string): string => `=TEXTJOIN(",",FALSE,${formula})`;

// Generated keys: short keys from few cells, so keys often meet, telling apart number and text, case, blank and empty
// text, offset and every component of a key, with an occasional error.
const POINTS = 6;
const SPAN = 2;
const KEY_CELLS: SheetData["data"][number] = [1, "x", "X", "y", { v: '="1"' }, { v: '=""' }, null, null];
const ERROR_CELLS: SheetData["data"][number] = [{ v: "=1/0" }, { v: "=NA()" }];
const ERROR_ODDS = 0.08;
const BASE_SEED = 722;
const SEEDS = 40;

const keyCell = (random: Random): SheetData["data"][number][number] => (random() < ERROR_ODDS ? pick(random, ERROR_CELLS) : pick(random, KEY_CELLS));
const generatedSheet = (random: Random, name: string, rows: number, columns: number): SheetData => ({
  name,
  data: Array.from({ length: rows }, () => Array.from({ length: columns }, () => keyCell(random))),
});
const pointsRow = (count: number): string => `{${Array.from({ length: count }, (_, at) => at + 1).join(",")}}`;

/** The stored keys' answers beside the same cells laid out: CUMCOUNT by the rows of K, CUMSUM by the columns of L. */
function storedAndLaidOut(random: Random, where: string): void {
  const sheets = [generatedSheet(random, "K", POINTS, SPAN), generatedSheet(random, "L", SPAN, POINTS)];
  const answers = valuesOn(sheets, [
    joined(`TAKE(CUMCOUNT(${ROWS_K}),${POINTS})`),
    joined("CUMCOUNT(K!A1:B6)"),
    joined(`TAKE(CUMSUM(${pointsRow(COLUMNS)},L!A1:FF${SHEET_ROWS}),,${POINTS})`),
    joined(`CUMSUM(${pointsRow(POINTS)},L!A1:F2)`),
  ]);
  assert.equal(answers[0], answers[1], `${where} rows`);
  assert.equal(answers[2], answers[3], `${where} columns`);
}

describe("CUMCOUNT and the by keys on a reference too large to lay out, on an empty sheet (#722)", () => {
  it("counts every row of blank keys as one group", () => {
    assert.deepEqual(onEmpty("=ROWS(CUMCOUNT(@))"), 262144);
    assert.deepEqual(onEmpty("=INDEX(CUMCOUNT(@),262144,1)"), 262143);
    assert.deepEqual(onEmpty("=INDEX(CUMCOUNT(@,FALSE),1,1)"), 262143);
  });

  it("answers #VALUE! for by keys of another size than the series", () => {
    ["=CUMSUM({1;2},@)", "=CUMSUM({1,2},@)", '=FILLNA({1;2},"ffill",@)', "=SHIFT({1;2},1,,@)", "=DIFF({1;2},1,@)"].forEach((formula) =>
      assert.deepEqual(onEmpty(formula), VALUE_ERROR.code, formula),
    );
  });

  it("pairs CORREL.CI's sides by their stored cells", () => {
    assert.deepEqual(onEmpty("=CORREL.CI(@,{1;2;3})"), NA_ERROR.code);
    assert.deepEqual(onEmpty("=CORREL.CI({1;2;3},@)"), NA_ERROR.code);
    assert.deepEqual(onEmpty("=CORREL.CI(@,@)"), DIV_ZERO_ERROR.code);
  });
});

describe("CUMCOUNT and the by keys on a reference too large to lay out, holding cells (#722)", () => {
  // The rule is that stored keys group as the same cells laid out, so it is checked over generated keys rather than
  // listed case by case.
  it("group generated stored keys as the same cells laid out", () => {
    runSeededChecks(BASE_SEED, SEEDS, [storedAndLaidOut]);
  });

  it("group the stored keys as the same cells laid out group them", () => {
    const answers = valuesOn([keys], [joined(`TAKE(CUMCOUNT(${ROWS_K}),5)`), joined("CUMCOUNT(K!A1:D5)"), joined(`TAKE(CUMCOUNT(${ROWS_K},FALSE),5)`)]);
    assert.equal(answers[0], "0,0,1,0,0");
    assert.equal(answers[1], answers[0]);
    // Row 4's blank key is shared by every blank row below the stored cells, so it counts them all down.
    assert.equal(answers[2], `1,0,0,${TALL - 5},0`);
  });

  it("group a series of rows by the columns of stored keys", () => {
    const row = `{${Array.from({ length: COLUMNS }, (_, at) => at + 1).join(",")}}`;
    const answers = valuesOn([keys], [joined(`TAKE(CUMSUM(${row},${COLUMNS_K}),,5)`), joined(`CUMSUM({1,2,3,4,5},K!A1:E5)`)]);
    assert.equal(answers[0], "1,2,3,4,8");
    assert.equal(answers[1], answers[0]);
  });

  it("group a series of columns by the rows of stored keys", () => {
    const answers = valuesOn([keys], [joined(`TAKE(CUMSUM(SEQUENCE(${TALL}),${ROWS_K}),5)`), joined("CUMSUM(SEQUENCE(5),K!A1:D5)")]);
    assert.equal(answers[0], "1,2,4,4,5");
    assert.equal(answers[1], answers[0]);
  });

  it("pair CORREL.CI's stored cells at their places", () => {
    const left: SheetData = { name: "K", data: [[1], [2], [3], [4]] };
    const right: SheetData = { name: "L", data: [[4, 999], [3], [2], [1]] };
    const answers = valuesOn([left, right], [joined(`CORREL.CI(${ROWS_K},L!A1:XFD${TALL})`), joined("CORREL.CI(K!A1:B4,L!A1:B4)")]);
    assert.equal(answers[0], "-1,-1");
    assert.equal(answers[1], answers[0]);
  });

  it("answer #NUM! for RESAMPLE's keys, each as wide as the reference, once their shape fits", () => {
    const dates = `SEQUENCE(${TALL})`;
    assert.deepEqual(answerOn([keys], `=RESAMPLE(${dates},${dates},"D",SUM,${ROWS_K})`), NUM_ERROR.code);
  });

  it("answer RESAMPLE's stored key error before its function is checked", () => {
    const errors: SheetData = { name: "K", data: [[{ v: "=1/0" }]] };
    const dates = `SEQUENCE(${TALL})`;
    assert.deepEqual(answerOn([errors], `=RESAMPLE(${dates},${dates},"D",BOGUS,${ROWS_K})`), DIV_ZERO_ERROR.code);
  });

  it("answer the first error in the keys' reading order, after the shape", () => {
    const errors: SheetData = { name: "K", data: [[null, { v: "=1/0" }], [{ v: "=NA()" }]] };
    assert.deepEqual(answerOn([errors], `=CUMCOUNT(${ROWS_K})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn([errors], `=CUMSUM({1;2},${ROWS_K})`), VALUE_ERROR.code);
    assert.deepEqual(answerOn([errors], `=RESAMPLE({1;2},{3;4},"D",SUM,${ROWS_K})`), VALUE_ERROR.code);
    const row = `{${Array.from({ length: COLUMNS }, (_, at) => at + 1).join(",")}}`;
    assert.deepEqual(answerOn([errors], `=CUMSUM(${row},${COLUMNS_K})`), NA_ERROR.code);
  });
});
