// An error given to a math function that reads a number (#292): its answer, where SQRT, ROUND,
// MOD and others read it as 0 (`=SQRT(#VALUE!)` was 0, `=FIND(INT(FIND(0,"12")),C3)` was 3).
// The generated check: an error in any argument position is the answer, the first one left to
// right. Rerun with NUMBERERRORS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numberOrError } from "../../src/engine/registry.ts";
import { NA_ERROR, DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("numberOrError", () => {
  // Text that is no number is #VALUE! and a logical value 1 or 0, as Excel reads them (#298).
  it("keeps an error, reads numeric text and logical values, and is #VALUE! for other text", () => {
    assert.equal(numberOrError(NA_ERROR), NA_ERROR);
    assert.equal(numberOrError(DIV_ZERO_ERROR), DIV_ZERO_ERROR);
    assert.equal(numberOrError(2.5), 2.5);
    assert.equal(numberOrError("3"), 3);
    assert.equal(numberOrError(true), 1);
    assert.equal(numberOrError(false), 0);
    assert.equal(numberOrError(""), VALUE_ERROR);
    assert.equal(numberOrError("a"), VALUE_ERROR);
  });
});

describe("an error given to a math function", () => {
  it("is the answer, written or computed", () => {
    assert.equal(formulaValue("=SQRT(#VALUE!)"), "#VALUE!");
    assert.equal(formulaValue("=ROUND(#DIV/0!,1)"), "#DIV/0!");
    assert.equal(formulaValue("=MOD(#N/A,2)"), "#N/A");
    assert.equal(formulaValue("=EXP(1/0)"), "#DIV/0!");
    assert.equal(formulaValue("=INT(SQRT(-1))"), "#NUM!");
    assert.equal(valueBelow([[45000]], '=FIND(INT(FIND(0,"12")),A1)'), "#VALUE!");
  });

  it("is the answer of a lookup or IRR given it where a number is read", () => {
    const rows = [["a", 7]];
    assert.equal(valueBelow(rows, '=VLOOKUP("a",A1:B1,#N/A,FALSE)'), "#N/A");
    assert.equal(valueBelow(rows, '=HLOOKUP("a",A1:B1,#N/A,FALSE)'), "#N/A");
    assert.equal(valueBelow(rows, '=MATCH("a",A1:A1,#N/A)'), "#N/A");
    assert.equal(valueBelow(rows, '=XLOOKUP("a",A1:A1,B1:B1,"none",#N/A)'), "#N/A");
    assert.equal(valueBelow(rows, '=XMATCH("a",A1:A1,0,#DIV/0!)'), "#DIV/0!");
    assert.equal(valueBelow([[-100], [110]], "=IRR(A1:A2,#N/A)"), "#N/A");
    assert.equal(valueBelow(rows, '=VLOOKUP("a",A1:B1,2,FALSE)'), 7);
  });

  it("is the first one, left to right", () => {
    assert.equal(formulaValue("=POWER(#N/A,1/0)"), "#N/A");
    assert.equal(formulaValue("=ROUND(2,#DIV/0!)"), "#DIV/0!");
  });

  it("is caught by what catches errors, and an untaken branch is never read", () => {
    assert.equal(formulaValue('=IFERROR(SQRT(#N/A),"x")'), "x");
    assert.equal(formulaValue("=ISERROR(INT(#DIV/0!))"), true);
    assert.equal(formulaValue("=IF(TRUE,1,SQRT(#N/A))"), 1);
  });

  it("leaves numbers, numeric text and blanks as they were read", () => {
    assert.equal(formulaValue("=ROUND(2.345,2)"), 2.35);
    assert.equal(formulaValue('=SQRT("16")'), 4);
    assert.equal(valueBelow([[""]], "=INT(A1)"), 0);
    assert.equal(formulaValue("=LOG(100)"), 2);
    assert.equal(formulaValue("=TRUNC(2.7)"), 2);
  });

  it("answer element by element over a range, FLOOR and CEILING included", () => {
    assert.deepEqual(spilledBeside("=FLOOR(A1:A3,1)", [[1.2], [2.5], [3.7]]), [[1], [2], [3]]);
    assert.deepEqual(spilledBeside("=CEILING(A1:A3,1)", [[1.2], [2.5], [3.7]]), [[2], [3], [4]]);
    assert.deepEqual(spilledBeside("=SQRT(A1:A2)", [[4], ["=NA()"]]), [[2], ["#N/A"]]);
  });
});

const baseSeed = Number(process.env.NUMBERERRORS_SEED ?? Date.now() % 1_000_000);
const FUNCTIONS: [string, number][] = [
  ["ROUND", 2],
  ["ROUNDUP", 2],
  ["ROUNDDOWN", 2],
  ["FLOOR", 2],
  ["CEILING", 2],
  ["POWER", 2],
  ["SQRT", 1],
  ["MOD", 2],
  ["INT", 1],
  ["TRUNC", 2],
  ["EXP", 1],
  ["LN", 1],
  ["LOG", 2],
  ["LOG10", 1],
];
const ERRORS = ["#N/A", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?"];
const NUMBERS = ["1", "2.5", "4", "10", "0.5"];

describe(`errors in any position (seed ${baseSeed})`, () => {
  it("answer the first error", () => {
    const random = seededRandom(baseSeed);
    const pick = (from: string[]): string => from[Math.floor(random() * from.length)] ?? "1";
    Array.from({ length: 500 }).forEach(() => {
      const [name, count] = FUNCTIONS[Math.floor(random() * FUNCTIONS.length)] ?? ["SQRT", 1];
      const args = Array.from({ length: count }, () => (random() < 0.5 ? pick(ERRORS) : pick(NUMBERS)));
      const first = args.find((arg) => arg.startsWith("#"));
      if (first === undefined) return;
      const formula = `=${name}(${args.join(",")})`;
      assert.equal(formulaValue(formula), first, `seed ${baseSeed}: ${formula}`);
    });
  });
});
