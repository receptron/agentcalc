// VALUECOUNTS, DESCRIBE, CORRMATRIX, COVMATRIX and IMPUTE keep a table too large to lay out as its stored cells; each answered
// #ERROR! on S!A1:XFD262144. Every count and summary reads only a column's filled cells, and a pair of columns only
// the rows both fill, so stored cells answer as the same cells laid out; a matrix with a row and a column per column
// that could not be laid out answers #NUM!, the cap's answer, after the first error cell (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty } from "./oversizedSheets.ts";
import { generatedSheet, huge, storedAgreesWithLaidOut, type Cell } from "./oversizedEquivalence.ts";
import { runSeededChecks, type Random } from "./seededRandom.ts";
import { pairwiseMatrixTooLarge } from "../../src/engine/functions/table-profile-math.ts";
import type { SparseCells } from "../../src/engine/sparseCells.ts";

const CELLS: Cell[] = [1, 2, 2.5, -3, 4, 7, 0.5, true, "x", "y", { v: '=""' }, null, null];
const BASE_SEED = 748;
const SEEDS = 30;

// A table as wide as these columns, as tall as the sheet, is too large to lay out, while a matrix with a row and a
// column per column is not: the same columns over the generated rows lay the same cells out.
const NARROW_COLUMNS = "EZ";
const SHEET_ROWS = 1048576;
const GENERATED_ROWS = 6;
const narrowHuge = (sheet: string): string => `${sheet}!A1:${NARROW_COLUMNS}${SHEET_ROWS}`;
const narrowLaidOut = (sheet: string): string => `${sheet}!A1:${NARROW_COLUMNS}${GENERATED_ROWS}`;

// The widest table whose square matrix can be laid out: one more row and column, for headers, cannot.
const WIDEST_SQUARE = 11585;
const WIDEST_SQUARE_TABLE = "S!A1:QCO12000";

// Errors that tell the orders apart: a header's alone, and a body whose first error differs by rows and by columns.
const HEADER_ERROR: SheetData = { name: "H", data: [[{ v: '="a"+1' }]] };
const BODY_ERRORS: SheetData = { name: "B", data: [[{ v: '="a"+1' }], [null, { v: "=1/0" }], [{ v: "=NA()" }]] };
const BODY_ONLY_ERRORS: SheetData = { name: "Y", data: [[], [null, { v: "=1/0" }], [{ v: "=NA()" }]] };

// Each formula over the sheet X, `@` standing for the table.
const NARROW_FORMULAS = [
  "ARRAYTOTEXT(TAKE(CORRMATRIX(@),3,3))",
  'ARRAYTOTEXT(TAKE(CORRMATRIX(@,"spearman",TRUE),4,4))',
  "ARRAYTOTEXT(TAKE(COVMATRIX(@,FALSE),3,3))",
  "ARRAYTOTEXT(TAKE(DESCRIBE(@,TRUE),,4))",
  'ARRAYTOTEXT(DESCRIBE(@,FALSE,"all"))',
  'ARRAYTOTEXT(DESCRIBE(@,TRUE,"object"))',
];

/** Each formula over the narrow table too large to lay out beside the same formula over the generated rows. */
function narrowAgreesWithLaidOut(random: Random, where: string): void {
  const formulas = NARROW_FORMULAS.flatMap((formula) => [narrowHuge("X"), narrowLaidOut("X")].map((table) => `=${formula.replaceAll("@", table)}`));
  const answers = valuesOn([generatedSheet(random, "X", CELLS)], formulas);
  NARROW_FORMULAS.forEach((formula, at) => assert.deepEqual(answers[2 * at], answers[2 * at + 1], `${where} ${formula}`));
}

describe("VALUECOUNTS, DESCRIBE, CORRMATRIX and COVMATRIX on an empty reference too large to lay out (part of #748)", () => {
  it("reads no value from its blank cells", () => {
    assert.deepEqual(onEmpty("=VALUECOUNTS(@)"), CALC_ERROR.code);
    assert.deepEqual(onEmpty('=DESCRIBE(@,FALSE,"object")'), CALC_ERROR.code);
    assert.deepEqual(answerOn([{ name: "S", data: [] }], `=ARRAYTOTEXT(TAKE(DESCRIBE(${narrowHuge("S")}),,2))`), onEmpty('=ARRAYTOTEXT(DESCRIBE({""}))'));
  });

  it("answers #NUM! for a matrix too large to lay out, after the method, the flags and the first error cell", () => {
    assert.deepEqual(onEmpty("=CORRMATRIX(@)"), NUM_ERROR.code);
    assert.deepEqual(onEmpty("=COVMATRIX(@,TRUE,TRUE)"), NUM_ERROR.code);
    assert.deepEqual(onEmpty('=CORRMATRIX(@,"bad")'), VALUE_ERROR.code);
    assert.deepEqual(onEmpty('=COVMATRIX(@,"bad")'), VALUE_ERROR.code);
    const errors: SheetData = { name: "X", data: [[null, { v: "=1/0" }], [{ v: "=NA()" }]] };
    assert.deepEqual(answerOn([errors], `=CORRMATRIX(${huge("X")})`), NA_ERROR.code);
  });

  it("counts the headers' row and column in the matrix too large to lay out", () => {
    const column: SparseCells = { size: 1, places: [], values: [] };
    const columns = Array.from({ length: WIDEST_SQUARE }, () => column);
    assert.equal(pairwiseMatrixTooLarge(columns, false), false);
    assert.equal(pairwiseMatrixTooLarge(columns, true), true);
    assert.equal(pairwiseMatrixTooLarge([[1], ...columns.slice(1)], true), true);
    assert.equal(
      pairwiseMatrixTooLarge(
        Array.from({ length: WIDEST_SQUARE }, () => [1]),
        true,
      ),
      false,
    );
    const empty = [{ name: "S", data: [] }];
    assert.deepEqual(answerOn(empty, `=CORRMATRIX(${WIDEST_SQUARE_TABLE},,TRUE)`), NUM_ERROR.code);
    assert.deepEqual(answerOn(empty, `=COVMATRIX(${WIDEST_SQUARE_TABLE},,TRUE)`), NUM_ERROR.code);
  });

  it("answers the first body error column by column, before a header's, whether or not the matrix fits", () => {
    [huge, narrowHuge].forEach((table) => {
      assert.deepEqual(answerOn([BODY_ERRORS], `=CORRMATRIX(${table("B")},,TRUE)`), NA_ERROR.code, table("B"));
      assert.deepEqual(answerOn([BODY_ONLY_ERRORS], `=COVMATRIX(${table("Y")})`), NA_ERROR.code, table("Y"));
      assert.deepEqual(answerOn([HEADER_ERROR], `=CORRMATRIX(${table("H")},,TRUE)`), VALUE_ERROR.code, table("H"));
      assert.deepEqual(answerOn([HEADER_ERROR], `=COVMATRIX(${table("H")},,TRUE)`), VALUE_ERROR.code, table("H"));
    });
    assert.deepEqual(answerOn([BODY_ONLY_ERRORS], `=VALUECOUNTS(${huge("Y")})`), DIV_ZERO_ERROR.code);
  });
});

describe("VALUECOUNTS, DESCRIBE, CORRMATRIX and COVMATRIX on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored cells read as the same cells laid out, so it is checked over generated sheets rather
  // than listed case by case.
  it("answer generated stored cells as the same cells laid out", () => {
    storedAgreesWithLaidOut(
      BASE_SEED,
      SEEDS,
      ["ARRAYTOTEXT(VALUECOUNTS(@X))", "ARRAYTOTEXT(VALUECOUNTS(@X,TRUE))", "ARRAYTOTEXT(TAKE(DESCRIBE(@X,TRUE),,4))"],
      (random) => [generatedSheet(random, "X", CELLS)],
    );
  });

  it("answer a narrow stored table, matrices included, as the same cells laid out", () => {
    runSeededChecks(BASE_SEED, SEEDS, [narrowAgreesWithLaidOut]);
  });

  // DESCRIBE reads column by column, so the first error is the first column's, not the first in reading order.
  it("answers the first error cell column by column, the body before the headers", () => {
    const errors: SheetData = { name: "X", data: [[{ v: "=1/0" }, 1], [1, { v: "=NA()" }], [{ v: "=0^-1" }]] };
    assert.deepEqual(answerOn([errors], `=DESCRIBE(${huge("X")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn([errors], `=DESCRIBE(${huge("X")},TRUE)`), DIV_ZERO_ERROR.code);
    const headerError: SheetData = { name: "X", data: [[{ v: "=1/0" }], [{ v: "=NA()" }]] };
    assert.deepEqual(answerOn([headerError], `=DESCRIBE(${narrowHuge("X")},TRUE)`), NA_ERROR.code);
  });
});

// IMPUTE answers the whole table, which could not be laid out, so past every refusal it answers #NUM!, the cap's answer.
describe("IMPUTE on a reference too large to lay out (part of #748)", () => {
  const textOnTop: SheetData = { name: "S", data: [["x"], [1], [{ v: "=NA()" }]] };
  const onTextOnTop = (formula: string): unknown => answerOn([textOnTop], formula.replaceAll("@", "S!A1:XFD262144"));

  it("answers #NUM! once nothing refuses the table", () => {
    ["=IMPUTE(@)", '=IMPUTE(@,"median")', '=IMPUTE(@,"most_frequent")', '=IMPUTE(@,"knn",3)', '=IMPUTE(@,"iterative")'].forEach((formula) =>
      assert.deepEqual(onEmpty(formula), NUM_ERROR.code, formula),
    );
    assert.deepEqual(onTextOnTop("=IMPUTE(@,,,TRUE)"), NUM_ERROR.code);
  });

  it("answers the settings' refusal, then the first error that is not missing, then the method's refusal of a column", () => {
    assert.deepEqual(onEmpty('=IMPUTE(@,"bad")'), VALUE_ERROR.code);
    assert.deepEqual(onEmpty('=IMPUTE(@,"knn",1/0)'), DIV_ZERO_ERROR.code);
    const errors: SheetData = { name: "S", data: [["x", { v: "=NA()" }, { v: "=1/0" }]] };
    assert.deepEqual(answerOn([errors], '=IMPUTE(S!A1:XFD262144,"bad")'), VALUE_ERROR.code);
    assert.deepEqual(answerOn([errors], "=IMPUTE(S!A1:XFD262144)"), DIV_ZERO_ERROR.code);
    // Row by row, B1's error comes before A2's, which a column-by-column scan would answer.
    const twoErrors: SheetData = { name: "S", data: [[{ v: "=NA()" }, { v: "=1/0" }], [{ v: '="a"+1' }]] };
    assert.deepEqual(answerOn([twoErrors], "=IMPUTE(S!A1:XFD262144)"), DIV_ZERO_ERROR.code);
    ["=IMPUTE(@)", '=IMPUTE(@,"knn")', '=IMPUTE(@,"iterative")', '=IMPUTE(@,"median")'].forEach((formula) =>
      assert.deepEqual(onTextOnTop(formula), VALUE_ERROR.code, formula),
    );
    assert.deepEqual(onTextOnTop('=IMPUTE(@,"most_frequent")'), VALUE_ERROR.code);
    const textBesideNumbers: SheetData = {
      name: "S",
      data: [
        ["x", 1],
        ["y", 2],
      ],
    };
    assert.deepEqual(answerOn([textBesideNumbers], '=IMPUTE(S!A1:XFD262144,"most_frequent")'), NUM_ERROR.code);
  });
});
