// Text and logical values given where a function reads a number (#298): text that is no number is
// #VALUE! and TRUE / FALSE are 1 / 0, as in Excel, where both read as 0 (`=ROUND("a",1)` was 0).
// The generated checks: any such text in any position is #VALUE!, and a logical value answers as
// its number. Rerun with TEXTNUMBER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

// A1 is text, A2 blank, A3 a formula answering "", B1 TRUE.
const ROWS = [
  ["text", true],
  ["", 2],
  ['=""', 3],
];

describe("text given where a number is read", () => {
  it("is #VALUE!, written or referenced", () => {
    assert.equal(formulaValue('=ROUND("a",1)'), "#VALUE!");
    assert.equal(formulaValue('=SQRT("a")'), "#VALUE!");
    assert.equal(formulaValue('=POWER(2,"a")'), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=ROUND(A1,1)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=ROUND(A3,1)"), "#VALUE!");
    assert.equal(formulaValue('=ROUND("",1)'), "#VALUE!");
    assert.equal(valueBelow(ROWS, '=MATCH(2,B1:B3,"a")'), "#VALUE!");
    assert.equal(valueBelow(ROWS, '=VLOOKUP(2,B1:B3,"a")'), "#VALUE!");
  });

  it("is its number when it is one, as VALUE reads it", () => {
    assert.equal(formulaValue('=ROUND("12.34",1)'), 12.3);
    assert.equal(formulaValue('=ROUND(" 3 ",0)'), 3);
    assert.equal(formulaValue('=ROUND("1e2",0)'), 100);
    assert.equal(formulaValue('=ROUND("50%",2)'), 0.5);
  });
});

describe("a logical value, a blank cell and an empty argument", () => {
  it("TRUE and FALSE are 1 and 0", () => {
    assert.equal(formulaValue("=ROUND(TRUE,0)"), 1);
    assert.equal(formulaValue("=POWER(2,FALSE)"), 1);
    assert.equal(valueBelow(ROWS, "=ROUND(B1,0)"), 1);
  });

  it("a blank cell and an argument written empty are 0", () => {
    assert.equal(valueBelow(ROWS, "=ROUND(A2,1)"), 0);
    assert.equal(formulaValue("=ROUND(1.5,)"), 2);
  });
});

const baseSeed = Number(process.env.TEXTNUMBER_SEED ?? Date.now() % 1_000_000);
const CALLS: [string, number][] = [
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
const NUMBERS = ["2.5", "4", "1", '"3"'];
const WORDS = ['"a"', '""', '"x1"', '"--"'];

describe(`generated calls (seed ${baseSeed})`, () => {
  it("are #VALUE! with text in any position, and a logical answers as its number", () => {
    const random = seededRandom(baseSeed);
    const pick = <T>(xs: T[]): T => xs[Math.floor(random() * xs.length)] ?? xs[0]!;
    Array.from({ length: 300 }).forEach(() => {
      const [name, count] = pick(CALLS);
      const args = Array.from({ length: count }, () => pick(NUMBERS));
      const at = Math.floor(random() * count);
      const withText = args.map((arg, index) => (index === at ? pick(WORDS) : arg));
      assert.equal(formulaValue(`=${name}(${withText.join(",")})`), "#VALUE!", `seed ${baseSeed}: ${name}(${withText.join(",")})`);
      const logical = random() < 0.5 ? "TRUE" : "FALSE";
      const asLogical = formulaValue(`=${name}(${args.map((arg, index) => (index === at ? logical : arg)).join(",")})`);
      const asNumber = formulaValue(`=${name}(${args.map((arg, index) => (index === at ? (logical === "TRUE" ? "1" : "0") : arg)).join(",")})`);
      assert.equal(asLogical, asNumber, `seed ${baseSeed}: ${name} with ${logical}`);
    });
  });
});
