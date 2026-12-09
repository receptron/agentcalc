// An argument written empty (#263): `=VLOOKUP(x,r,2,)` is an exact match, as in Excel, where the
// trailing empty argument used to be dropped and read as left out (an approximate match).
// The generated check: a trailing comma adds exactly one empty argument. Rerun with EMPTYARGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const UNSORTED = [
  ["b", 2],
  ["a", 1],
  ["c", 3],
];

describe("parseFunctionArgs", () => {
  it("keeps a trailing empty argument, and gives no argument for empty brackets", () => {
    assert.deepEqual(parseFunctionArgs("1,2,"), ["1", "2", ""]);
    assert.deepEqual(parseFunctionArgs(","), ["", ""]);
    assert.deepEqual(parseFunctionArgs("1, "), ["1", ""]);
    assert.deepEqual(parseFunctionArgs(""), []);
    assert.deepEqual(parseFunctionArgs("  "), []);
  });
});

describe("a trailing empty argument a function reads as Excel does", () => {
  it("makes VLOOKUP, HLOOKUP and MATCH exact", () => {
    assert.equal(valueBelow(UNSORTED, '=VLOOKUP("a",A1:B3,2,)'), 1);
    assert.equal(valueBelow(UNSORTED, '=MATCH("a",A1:A3,)'), 2);
    assert.equal(valueBelow(UNSORTED, '=HLOOKUP("x",A1:B3,1,)'), "#N/A");
  });

  it("is 0 for DB's month, DDB's factor and ROUND's digits", () => {
    assert.equal(formulaValue("=DB(1000,100,10,1,)"), "#NUM!");
    assert.equal(formulaValue("=DDB(2400,300,10,1,)"), "#NUM!");
    assert.equal(formulaValue("=ROUND(1.5,)"), 2);
    assert.equal(formulaValue("=ROUNDDOWN(1.5,)"), 1);
  });

  it("is 0 when a function answers with it, at the end or in the middle", () => {
    assert.equal(formulaValue("=IF(FALSE,1,)"), 0);
    assert.equal(formulaValue("=IF(TRUE,,1)"), 0);
    assert.equal(formulaValue("=IFERROR(1/0,)"), 0);
    assert.equal(formulaValue("=IFNA(NA(),)"), 0);
    assert.equal(formulaValue("=CHOOSE(2,1,)"), 0);
    assert.equal(formulaValue("=CHOOSE(1,,2)"), 0);
    assert.equal(formulaValue("=SWITCH(1,1,)"), 0);
    assert.equal(formulaValue("=IFS(TRUE,)"), 0);
  });
});

describe("a trailing empty argument any other function is handed without", () => {
  it("answers as the call without it", () => {
    const pairs: [string, string][] = [
      ['=CONCAT("a",)', '=CONCAT("a")'],
      ["=AND(TRUE,)", "=AND(TRUE)"],
      ['=LEFT("abc",)', '=LEFT("abc")'],
      ["=LOG(100,)", "=LOG(100)"],
      ['=SUBSTITUTE("a-a","-","",)', '=SUBSTITUTE("a-a","-","")'],
      ["=YEARFRAC(DATE(2020,1,1),DATE(2020,7,1),)", "=YEARFRAC(DATE(2020,1,1),DATE(2020,7,1))"],
      ["=BETA.INV(0.5,2,3,)", "=BETA.INV(0.5,2,3)"],
    ];
    pairs.forEach(([withEmpty, without]) => assert.equal(formulaValue(withEmpty), formulaValue(without), withEmpty));
    assert.equal(valueBelow([[3], [1], [2]], "=RANK(A1,A1:A3,)"), 1);
    assert.equal(valueBelow([[3], [1], [2]], "=XMATCH(1,A1:A3,,)"), 2);
  });
});

const baseSeed = Number(process.env["EMPTYARGS_SEED"] ?? Date.now() % 1_000_000);
const PIECES = ["1", "A1", '"a,b"', "(1,2)", "{1,2}", "SUM(1,2)", ""];

describe(`trailing commas (seed ${baseSeed})`, () => {
  it("add one empty argument, and nothing else", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 1000 }).forEach(() => {
      const pieces = Array.from({ length: 1 + Math.floor(random() * 4) }, () => PIECES[Math.floor(random() * PIECES.length)] ?? "");
      const text = pieces.join(",");
      const args = parseFunctionArgs(text);
      assert.deepEqual(parseFunctionArgs(`${text},`), [...(text.trim() === "" ? [""] : args), ""], `seed ${baseSeed}: ${text}`);
    });
  });
});
