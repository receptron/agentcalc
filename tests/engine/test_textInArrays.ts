// Text inside an array or a reference is skipped by an aggregate, numeric text included, as in
// Excel (#259). Text written directly as an argument is read as a number, and a number typed into
// a cell as text is a number. Generated: TEXT_IN_ARRAYS_SEED=<seed> replays a run.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("text inside an array", () => {
  it("is skipped by SUM, COUNT, AVERAGE, MAX, MIN and NPV", () => {
    assert.equal(formulaValue('=SUM({"100",100})'), 100);
    assert.equal(formulaValue('=COUNT({"100",100})'), 1);
    assert.equal(formulaValue('=AVERAGE({"100",100})'), 100);
    assert.equal(formulaValue('=MAX({"5",1})'), 1);
    assert.equal(formulaValue('=MIN({"-5",1})'), 1);
    assert.equal(formulaValue('=NPV(0.1,{"100",100})'), 100 / 1.1);
  });

  it("is skipped where a call answers it", () => {
    assert.equal(formulaValue('=SUM(TEXT({5,6},"0"))'), 0);
    assert.equal(formulaValue('=COUNT(IF(TRUE,{"7",-3}))'), 1);
  });

  it("leaves no number, so the statistic has nothing to work on", () => {
    assert.equal(formulaValue('=AVERAGE({"1","2"})'), "#DIV/0!");
    assert.equal(formulaValue('=IRR({"-100","110"})'), "#NUM!");
    assert.equal(formulaValue('=PRODUCT({"2","3"})'), 0);
  });
});

describe("GCD, LCM and MULTINOMIAL", () => {
  it("read the numeric text of an array as its number, unlike SUM (see test_wholeNumberReading.ts)", () => {
    assert.equal(formulaValue('=GCD({"4","6"})'), 2);
    assert.equal(formulaValue('=LCM({"4","6"})'), 12);
    assert.equal(formulaValue('=MULTINOMIAL({"2","3"})'), 10);
  });
});

describe("text written as an argument", () => {
  it("is read as its number", () => {
    assert.equal(formulaValue('=SUM("100",1)'), 101);
    assert.equal(formulaValue('=SUM(TEXT(5,"0"),1)'), 6);
    assert.equal(formulaValue('=COUNT("100",1)'), 2);
  });
});

// Column A: a formula answering "100", then 2 and 3. Column B: a formula answering "5", 1, 1. Column C: keys.
const ROWS: string[][] = [
  ['="100"', '="5"', "x"],
  ["2", "1", "x"],
  ["3", "1", "y"],
];

describe("text a formula cell answers, read through a reference", () => {
  it("is skipped by the aggregates", () => {
    assert.equal(valueBelow(ROWS, "=SUM(A1:A3)"), 5);
    assert.equal(valueBelow(ROWS, "=COUNT(A1:A3)"), 2);
  });

  it("is skipped by the conditional aggregates' values", () => {
    assert.equal(valueBelow(ROWS, '=SUMIF(C1:C3,"x",A1:A3)'), 2);
    assert.equal(valueBelow(ROWS, '=SUMIFS(A1:A3,C1:C3,"x")'), 2);
    assert.equal(valueBelow(ROWS, '=AVERAGEIF(C1:C3,"x",A1:A3)'), 2);
    assert.equal(valueBelow(ROWS, '=AVERAGEIFS(A1:A3,C1:C3,"x")'), 2);
    assert.equal(valueBelow(ROWS, '=MAXIFS(A1:A3,C1:C3,"x")'), 2);
  });

  it("is skipped by AVERAGEIF's sum when the numbers' sum overflows", () => {
    const rows = [
      ['="1E307"', "x"],
      ["9E307", "x"],
      ["9E307", "x"],
    ];
    assert.equal(valueBelow(rows, '=AVERAGEIF(B1:B3,"x",A1:A3)'), 9e307);
  });

  it("drops its pair from the paired statistics", () => {
    assert.equal(valueBelow(ROWS, "=SUMX2MY2(A1:A3,B1:B3)"), 4 - 1 + 9 - 1);
    assert.equal(valueBelow(ROWS, "=CORREL(A1:A3,B1:B3)"), "#DIV/0!");
  });

  it("counts as text, 0, in the A-variants", () => {
    assert.equal(valueBelow(ROWS, "=AVERAGEA(A1:A3)"), 5 / 3);
    assert.equal(valueBelow(ROWS, "=COUNTA(A1:A3)"), 3);
    assert.equal(valueBelow(ROWS, "=MAXA(A1:A3)"), 3);
  });
});

describe("a number typed into a cell as text", () => {
  it("is still a number to a reference", () => {
    const typed = [["100"], ["1,200"], ["25%"], ["$5"]];
    assert.equal(valueBelow(typed, "=SUM(A1:A4)"), 100 + 1200 + 0.25 + 5);
    assert.equal(valueBelow(typed, "=COUNT(A1:A4)"), 4);
  });
});

const SEED = Number(process.env["TEXT_IN_ARRAYS_SEED"] ?? Date.now() % 1_000_000);
const NUMBERS = ["100", "-3", "2.5", "0", "7"];
const OTHERS = ['"100"', '"1,200"', '"25%"', '"abc"', '""', '" 7 "', "TRUE", "FALSE"];
// Each aggregate, and what it answers over no numbers at all.
const OVER_NOTHING: Record<string, string | number> = {
  SUM: 0,
  COUNT: 0,
  AVERAGE: "#DIV/0!",
  MAX: 0,
  MIN: 0,
  PRODUCT: 0,
  MEDIAN: "#NUM!",
  STDEV: "#DIV/0!",
  SUMSQ: 0,
};
const AGGREGATES = Object.keys(OVER_NOTHING);
const CASES = 300;
const MAX_ITEMS = 6;

describe(`an aggregate over an array answers as over its numbers alone (seed ${SEED})`, () => {
  it("for generated arrays", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const items = Array.from({ length: 1 + Math.floor(random() * MAX_ITEMS) }, () => pick(random, random() < 0.5 ? NUMBERS : OTHERS));
      const numbers = items.filter((item) => NUMBERS.includes(item));
      const name = pick(random, AGGREGATES);
      const whole = formulaValue(`=${name}({${items.join(",")}})`);
      const alone = numbers.length > 0 ? formulaValue(`=${name}({${numbers.join(",")}})`) : OVER_NOTHING[name];
      assert.deepEqual(whole, alone, `seed ${SEED}: ${name} over {${items.join(",")}}`);
    });
  });
});
