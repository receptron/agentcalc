// FORECAST.SCORE's actual, forecast and training series and DM.TEST's three series keep a reference too large to lay
// out as its stored cells; each answered #ERROR! on S!A1:XFD262144. A point is a place every series fills and a
// training point pairs with the one a season before it, so stored series answer as the same cells laid out (part of
// #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty } from "./oversizedSheets.ts";
import { generatedSheet, huge, storedAgreesWithLaidOut, type Cell } from "./oversizedEquivalence.ts";
import { pick, type Random } from "./seededRandom.ts";

const POINTS: Cell[] = [1, 2, 2.5, -3, 4, 7, 0.5, null, null, "x"];
const BASE_SEED = 748;
const SEEDS = 30;
const SHEET_COLUMNS = 16384;
const TRAINING_SPAN = 3;

/** A training series along the first row of the cells laid out: a season pairs places along one row the same way at
 *  any width. */
const trainingSheet = (random: Random): SheetData => ({ name: "R", data: [Array.from({ length: TRAINING_SPAN }, () => pick(random, POINTS))] });

// Each formula over the sheets A (actual), P and Q (forecasts; F holds the formulas) and R (training series), `@` standing for a sheet's name.
const FORMULAS = [
  'FORECAST.SCORE(@A,@P,"smape")',
  'FORECAST.SCORE(@A,@P,"wape")',
  'FORECAST.SCORE(@A,@P,"pinball",,,0.3)',
  'FORECAST.SCORE(@A,@P,"mase",@R,1)',
  'FORECAST.SCORE(@A,@P,"rmsse",@R,2)',
  "ARRAYTOTEXT(DM.TEST(@A,@P,@Q))",
  // The statistic and p-value read whole, since ARRAYTOTEXT shows fewer digits than a number holds.
  "INDEX(DM.TEST(@A,@P,@Q),1,2)",
  "INDEX(DM.TEST(@A,@P,@Q),2,2)",
  'INDEX(DM.TEST(@A,@P,@Q,1,"mae"),1,2)',
  'INDEX(DM.TEST(@A,@P,@Q,1,"mae"),2,2)',
];

const sheetsOf = (random: Random): SheetData[] => [...["A", "P", "Q"].map((name) => generatedSheet(random, name, POINTS)), trainingSheet(random)];

describe("FORECAST.SCORE and DM.TEST on an empty reference too large to lay out (part of #748)", () => {
  it("reads no point from its blank cells", () => {
    assert.deepEqual(onEmpty('=FORECAST.SCORE(@,@,"wape")'), CALC_ERROR.code);
    assert.deepEqual(onEmpty("=DM.TEST(@,@,@)"), CALC_ERROR.code);
    assert.deepEqual(onEmpty('=FORECAST.SCORE({1;2},{1;3},"mase",@,1)'), DIV_ZERO_ERROR.code);
  });

  it("answers #N/A for a series of another length, and for an interval's bounds", () => {
    assert.deepEqual(onEmpty('=FORECAST.SCORE(@,{1;2},"wape")'), NA_ERROR.code);
    assert.deepEqual(onEmpty("=DM.TEST({1;2},@,{1;2})"), NA_ERROR.code);
    assert.deepEqual(onEmpty('=FORECAST.SCORE(@,@,"coverage")'), NA_ERROR.code);
  });
});

describe("FORECAST.SCORE and DM.TEST on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored cells read as the same cells laid out, so it is checked over generated sheets rather
  // than listed case by case.
  it("answer generated stored series as the same cells laid out", () => {
    storedAgreesWithLaidOut(BASE_SEED, SEEDS, FORMULAS, sheetsOf);
  });

  it("answers the first error cell, actual before forecast, then #VALUE! for a point that is no number", () => {
    const sheets: SheetData[] = [
      { name: "A", data: [[1, { v: "=NA()" }]] },
      { name: "P", data: [[{ v: "=1/0" }, 1]] },
      { name: "T", data: [[1, "x"]] },
      { name: "U", data: [["x", { v: "=1/0" }]] },
    ];
    assert.deepEqual(answerOn(sheets, `=FORECAST.SCORE(${huge("A")},${huge("P")},"wape")`), NA_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=DM.TEST(${huge("P")},${huge("A")},${huge("A")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=FORECAST.SCORE({1;2},{1;3},"mase",${huge("T")})`), VALUE_ERROR.code);
    // An error cell answers before a training point that is no number, and before an interval's bounds.
    assert.deepEqual(answerOn(sheets, `=FORECAST.SCORE(1,2,"mase",${huge("U")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=FORECAST.SCORE(1,${huge("U")},"coverage")`), DIV_ZERO_ERROR.code);
  });

  // A season of a full row pairs each cell with the one above it, as a season of 1 does down one column.
  it("pairs a stored training point with the one a season of places before it", () => {
    const training: SheetData = { name: "R", data: [[2], [5], [4], [9]] };
    const [stored, written] = valuesOn(
      [training],
      [`=FORECAST.SCORE({1;2},{1;3},"mase",${huge("R")},${SHEET_COLUMNS})`, '=FORECAST.SCORE({1;2},{1;3},"mase",R!A1:A4,1)'],
    );
    assert.deepEqual(stored, written);
    assert.equal(typeof stored, "number");
  });
});
