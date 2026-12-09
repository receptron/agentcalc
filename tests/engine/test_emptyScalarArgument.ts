// An argument written empty in a listed place of a built-in function reads as the value written
// there: `=DAYS(,5)` as `=DAYS(0,5)`, `=TEXTJOIN(",",,…)` as `=TEXTJOIN(",",TRUE,…)`. Expected answers
// are Excel's, as formulon recorded them (tests/engine/fixtures/empty-scalar-argument-excel.json) and as IronCalc's
// Excel-saved workbooks record them (empty-scalar-argument-ironcalc.json).
// The generated check writes empties into random calls; rerun one seed with EMPTY_SCALAR_SEED=<seed>.
// NOT_YET lists the recorded cases the engine still answers differently, each with why; it may only shrink.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyArgumentsAsRead } from "../../src/engine/emptyArgumentRefusal.ts";
import type { CellValue } from "../../src/engine/index.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { itMatchesExcelUnlessNotYet, sameWithin } from "./notYetCases.ts";
import { answerInGrid, assertRecordedCase, gridCases, recordedCases, type GridCase } from "./recordedExcelCases.ts";

describe("emptyArgumentsAsRead", () => {
  it("writes the value a listed place reads an empty argument as", () => {
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["", "5"]), ["0", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["5", " "]), ["5", "0"]);
    assert.deepEqual(emptyArgumentsAsRead("T.DIST", ["", "", ""]), ["0", "0", "FALSE"]);
    assert.deepEqual(emptyArgumentsAsRead("TEXTJOIN", ['","', "", '"a"']), ['","', "TRUE", '"a"']);
    assert.deepEqual(emptyArgumentsAsRead("DATE", ["", "", ""]), ["0", "0", "0"]);
    assert.deepEqual(emptyArgumentsAsRead("NORM.DIST", ["", "", "", ""]), ["0", "0", "0", "FALSE"]);
    assert.deepEqual(emptyArgumentsAsRead("NORM.S.DIST", ["", ""]), ["0", "FALSE"]);
    assert.deepEqual(emptyArgumentsAsRead("CONFIDENCE.T", ["0.05", "", "50"]), ["0.05", "0", "50"]);
  });

  it("leaves an argument written out, an unlisted place, an unlisted function and no arguments alone", () => {
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["1", "5"]), ["1", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS360", ["1", "", ""]), ["1", "0", ""]);
    assert.deepEqual(emptyArgumentsAsRead("NORM.S.DIST", ["", "", ""]), ["0", "FALSE", ""]);
    assert.deepEqual(emptyArgumentsAsRead("NORM.S.INV", [""]), [""]);
    assert.deepEqual(emptyArgumentsAsRead("TEXTJOIN", ['","', "TRUE", "", '"b"']), ['","', "TRUE", "", '"b"']);
    assert.deepEqual(emptyArgumentsAsRead("POWER", ["2", ""]), ["2", ""]);
    assert.deepEqual(emptyArgumentsAsRead("days", ["", "5"]), ["", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS", []), []);
  });
});

// Each listed place, written empty and written with the value it reads as.
const BOTH_WAYS: readonly (readonly [string, string])[] = [
  ["=DAYS(,5)", "=DAYS(0,5)"],
  ["=DAYS(5,)", "=DAYS(5,0)"],
  ["=DAYS360(,40)", "=DAYS360(0,40)"],
  ["=DAYS360(40,)", "=DAYS360(40,0)"],
  ["=DATE(,6,15)", "=DATE(0,6,15)"],
  ["=DATE(2025,6,)", "=DATE(2025,6,0)"],
  ["=DATE(,,)", "=DATE(0,0,0)"],
  ['=DATEDIF(,5,"d")', '=DATEDIF(0,5,"d")'],
  ['=DATEDIF(1,,"d")', '=DATEDIF(1,0,"d")'],
  ["=WEEKDAY(,1)", "=WEEKDAY(0,1)"],
  ["=WEEKDAY(10,)", "=WEEKDAY(10,0)"],
  ["=RANK(,{0;1;2},1)", "=RANK(0,{0;1;2},1)"],
  ["=LARGE({10;20;30},)", "=LARGE({10;20;30},0)"],
  ["=QUARTILE({3,4,6,7},)", "=QUARTILE({3,4,6,7},0)"],
  ["=TRIMMEAN({3,4,6,7},)", "=TRIMMEAN({3,4,6,7},0)"],
  ["=BINOM.INV(10,,0.5)", "=BINOM.INV(10,0,0.5)"],
  ["=T.DIST(,5,)", "=T.DIST(0,5,FALSE)"],
  ["=T.DIST(1,,TRUE)", "=T.DIST(1,0,TRUE)"],
  ["=BINOM.DIST(,10,0.3,TRUE)", "=BINOM.DIST(0,10,0.3,TRUE)"],
  ["=BINOM.DIST(7,8,0.7,)", "=BINOM.DIST(7,8,0.7,FALSE)"],
  ["=BINOM.INV(10,0.5,)", "=BINOM.INV(10,0.5,0)"],
  ["=CONFIDENCE.NORM(0.05,,50)", "=CONFIDENCE.NORM(0.05,0,50)"],
  ["=CONFIDENCE.T(,1,50)", "=CONFIDENCE.T(0,1,50)"],
  ["=EXPON.DIST(0.2,10,)", "=EXPON.DIST(0.2,10,FALSE)"],
  ["=GAMMA.DIST(10,9,2,)", "=GAMMA.DIST(10,9,2,FALSE)"],
  ["=GAMMA.INV(,9,2)", "=GAMMA.INV(0,9,2)"],
  ["=LOGNORM.DIST(4,,1.2,TRUE)", "=LOGNORM.DIST(4,0,1.2,TRUE)"],
  ["=LOGNORM.INV(0.5,,1.2)", "=LOGNORM.INV(0.5,0,1.2)"],
  ["=NORM.DIST(42,40,1.5,)", "=NORM.DIST(42,40,1.5,FALSE)"],
  ["=NORM.INV(0.5,,1.5)", "=NORM.INV(0.5,0,1.5)"],
  ["=NORM.S.DIST(,)", "=NORM.S.DIST(0,FALSE)"],
  ["=POISSON.DIST(2,5,)", "=POISSON.DIST(2,5,FALSE)"],
  ["=T.DIST.2T(,10)", "=T.DIST.2T(0,10)"],
  ["=T.DIST.RT(1,)", "=T.DIST.RT(1,0)"],
  ["=T.INV(,10)", "=T.INV(0,10)"],
  ["=T.INV.2T(0.5,)", "=T.INV.2T(0.5,0)"],
  ['=TEXTJOIN("-",,"a","","b")', '=TEXTJOIN("-",TRUE,"a","","b")'],
];

describe("an empty argument in a listed place", () => {
  BOTH_WAYS.forEach(([empty, written]) => {
    it(`${empty} answers as ${written}`, () => assert.deepEqual(formulaValue(empty), formulaValue(written)));
  });

  it("answers its value, not the place's default, nor too few arguments", () => {
    assert.equal(formulaValue("=WEEKDAY(10,)"), "#NUM!");
    assert.equal(formulaValue("=WEEKDAY(10)"), 3);
    assert.equal(formulaValue("=DAYS(5,)"), 5);
    assert.equal(formulaValue("=N(DAYS(,5))"), -5);
  });
});

const baseSeed = Number(process.env["EMPTY_SCALAR_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 300;
const EMPTY_CHANCE = 0.4;
// Calls of every listed function written in full; any of their places may be written empty.
const CALLS: readonly (readonly [string, readonly string[]])[] = [
  ["DAYS", ["45000", "44000"]],
  ["DAYS360", ["40", "400", "TRUE"]],
  ["DATEDIF", ["1", "400", '"m"']],
  ["WEEKDAY", ["45000", "2"]],
  ["RANK", ["2", "{0;1;2;3}", "1"]],
  ["LARGE", ["{10;20;30}", "2"]],
  ["QUARTILE", ["{3,4,6,7}", "3"]],
  ["TRIMMEAN", ["{3,4,6,7}", "0.5"]],
  ["BINOM.INV", ["10", "0.3", "0.5"]],
  ["T.DIST", ["1", "5", "TRUE"]],
  ["DATE", ["2025", "6", "15"]],
  ["BINOM.DIST", ["3", "10", "0.3", "TRUE"]],
  ["CONFIDENCE.NORM", ["0.05", "1", "50"]],
  ["CONFIDENCE.T", ["0.05", "1", "50"]],
  ["EXPON.DIST", ["0.2", "10", "TRUE"]],
  ["GAMMA.DIST", ["10", "9", "2", "TRUE"]],
  ["GAMMA.INV", ["0.3", "9", "2"]],
  ["LOGNORM.DIST", ["4", "3.5", "1.2", "TRUE"]],
  ["LOGNORM.INV", ["0.3", "3.5", "1.2"]],
  ["NORM.DIST", ["42", "40", "1.5", "TRUE"]],
  ["NORM.INV", ["0.3", "40", "1.5"]],
  ["NORM.S.DIST", ["1.5", "TRUE"]],
  ["POISSON.DIST", ["2", "5", "TRUE"]],
  ["T.DIST.2T", ["1", "10"]],
  ["T.DIST.RT", ["1", "10"]],
  ["T.INV", ["0.3", "10"]],
  ["T.INV.2T", ["0.3", "10"]],
  ["TEXTJOIN", ['"-"', "FALSE", '"a"', '""', '"b"']],
];

describe(`an empty argument written into a listed call (seed ${baseSeed})`, () => {
  it("answers as the call with each listed place's value written there", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [name, full] = pick(random, CALLS);
      const args = full.map((arg) => (random() < EMPTY_CHANCE ? "" : arg));
      const written = emptyArgumentsAsRead(name, args);
      const formula = `=${name}(${args.join(",")})`;
      assert.deepEqual(formulaValue(formula), formulaValue(`=${name}(${written.join(",")})`), `seed ${baseSeed}: ${formula}`);
    });
  });
});

const RECORDED_CASES = gridCases("empty-scalar-argument-excel.json");

const NOT_YET: Record<string, string> = {};

const GRID_SIZE = 6;
const FORMULA_ROW = GRID_SIZE - 1;
const FORMULA_COLUMN = GRID_SIZE - 1;
const TOLERANCE = 1e-9;

/** The formula in the grid's last cell beside its setup cells. */
const answer = (recorded: GridCase): CellValue => answerInGrid(recorded.setup, recorded.formula, GRID_SIZE, { row: FORMULA_ROW, col: FORMULA_COLUMN });

describe("an empty argument against Excel's recorded answers", () => {
  itMatchesExcelUnlessNotYet({
    cases: RECORDED_CASES,
    notYet: NOT_YET,
    matches: (recorded) => sameWithin(answer(recorded), recorded.expect, TOLERANCE),
    title: (recorded, reason) => `${recorded.id}: ${recorded.formula}${reason ? " (not yet)" : ""}`,
    explain: (recorded) => `${recorded.formula} answers ${String(answer(recorded))}`,
  });
});

describe("an empty argument against the answers IronCalc's Excel-saved workbooks record", () => {
  // Read through N(): a DATE answer is shown as a date, and Excel recorded its serial.
  recordedCases("empty-scalar-argument-ironcalc.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase({ ...recorded, formula: `=N(${recorded.formula.slice(1)})` }));
  });
});
