// An argument written empty in a listed place of a built-in function reads as the value written
// there: `=DAYS(,5)` as `=DAYS(0,5)`, `=TEXTJOIN(",",,…)` as `=TEXTJOIN(",",TRUE,…)`. Expected answers
// are Excel's, as formulon recorded them (tests/engine/fixtures/empty-scalar-argument-excel.json).
// The generated check writes empties into random calls; rerun one seed with EMPTY_SCALAR_SEED=<seed>.
// NOT_YET lists the recorded cases the engine still answers differently, each with why; it may only shrink.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyArgumentsAsRead } from "../../src/engine/emptyArgumentRefusal.ts";
import type { CellValue } from "../../src/engine/index.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { itMatchesExcelUnlessNotYet, sameWithin } from "./notYetCases.ts";
import { answerInGrid, gridCases, type GridCase } from "./recordedExcelCases.ts";

describe("emptyArgumentsAsRead", () => {
  it("writes the value a listed place reads an empty argument as", () => {
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["", "5"]), ["0", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["5", " "]), ["5", "0"]);
    assert.deepEqual(emptyArgumentsAsRead("T.DIST", ["", "", ""]), ["0", "0", "FALSE"]);
    assert.deepEqual(emptyArgumentsAsRead("TEXTJOIN", ['","', "", '"a"']), ['","', "TRUE", '"a"']);
  });

  it("leaves an argument written out, an unlisted place, an unlisted function and no arguments alone", () => {
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["1", "5"]), ["1", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS360", ["1", "", ""]), ["1", "", ""]);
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

const baseSeed = Number(process.env.EMPTY_SCALAR_SEED ?? Date.now() % 1_000_000);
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
