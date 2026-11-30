// An argument written empty (#263): `=VLOOKUP(x,r,2,)` is an exact match, as in Excel, where the
// trailing empty argument used to be dropped and read as left out (an approximate match).
// The generated check: a trailing empty argument reads as an empty one in the middle would, and a
// call without a trailing comma answers as before. Rerun with EMPTYARGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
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

describe("an empty argument where Excel reads 0 or FALSE", () => {
  it("makes VLOOKUP, HLOOKUP and MATCH exact", () => {
    assert.equal(valueBelow(UNSORTED, '=VLOOKUP("a",A1:B3,2,)'), 1);
    assert.equal(valueBelow(UNSORTED, '=MATCH("a",A1:A3,)'), 2);
    assert.equal(valueBelow(UNSORTED, '=HLOOKUP("x",A1:B3,1,)'), "#N/A");
  });

  it("is 0 for a number argument whose default differs", () => {
    assert.equal(formulaValue("=DB(1000,100,10,1,)"), "#NUM!");
    assert.equal(formulaValue("=ROUND(1.5,)"), 2);
    assert.equal(formulaValue('=LEFT("abc",)'), "");
    assert.equal(formulaValue("=AND(TRUE,)"), false);
    // PROB reads its bounds in either order, as LibreOffice does, so an upper of 0 spans 0 to 1.
    assert.equal(formulaValue("=PROB({1,2},{0.5,0.5},2,)"), formulaValue("=PROB({1,2},{0.5,0.5},2,0)"));
    assert.equal(formulaValue("=PROB({1,2},{0.5,0.5},2)"), 0.5);
  });

  it("is 0 when a function answers with it", () => {
    assert.equal(formulaValue("=IF(FALSE,1,)"), 0);
    assert.equal(formulaValue("=IF(TRUE,,1)"), 0);
    assert.equal(formulaValue("=IFERROR(1/0,)"), 0);
    assert.equal(formulaValue("=IFNA(NA(),)"), 0);
    assert.equal(formulaValue("=CHOOSE(2,1,)"), 0);
    assert.equal(formulaValue("=SWITCH(1,1,)"), 0);
    assert.equal(formulaValue("=IFS(TRUE,)"), 0);
    assert.equal(formulaValue("=LET(x,1,)"), 0);
  });

  it("is nothing to a text function", () => {
    assert.equal(formulaValue('=CONCAT("a",)'), "a");
    assert.equal(formulaValue('=TEXTJOIN(",",TRUE,"a",)'), "a");
  });

  it("is a 0 in a stack", () => {
    assert.deepEqual(spilledBeside("=HSTACK(1,2,)", [[""]]), [[1, 2, 0]]);
  });
});

describe("an empty argument where the default is what Excel reads it as", () => {
  it("takes the default", () => {
    assert.equal(valueBelow([[3], [1], [2]], "=RANK(A1,A1:A3,)"), 1);
    assert.equal(valueBelow([[3], [1], [2]], "=INDEX(A1:A3,2,)"), 1);
    assert.equal(formulaValue("=YEARFRAC(DATE(2020,1,1),DATE(2020,7,1),)"), 0.5);
    assert.equal(formulaValue("=WORKDAY(DATE(2024,1,5),1,)"), formulaValue("=WORKDAY(DATE(2024,1,5),1)"));
    assert.equal(formulaValue("=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,31),)"), 23);
    assert.equal(formulaValue("=BETA.DIST(0.5,2,3,TRUE,)"), formulaValue("=BETA.DIST(0.5,2,3,TRUE)"));
    assert.equal(formulaValue("=BETA.INV(0.5,2,3,)"), formulaValue("=BETA.INV(0.5,2,3)"));
  });

  it("keeps the answer the left-out argument gives where Excel's reading is unconfirmed", () => {
    assert.equal(valueBelow([[6], [2], [7]], '=SUMIF(A1:A3,">5",)'), 13);
    assert.equal(valueBelow([[1], [2]], "=XLOOKUP(9,A1:A2,A1:A2,)"), "#N/A");
    assert.equal(valueBelow([[3], [1], [2]], "=XMATCH(1,A1:A3,,)"), 2);
    assert.equal(formulaValue("=WEEKDAY(DATE(2024,1,1),)"), 2);
    assert.equal(formulaValue("=LOG(100,)"), 2);
  });
});

const baseSeed = Number(process.env.EMPTYARGS_SEED ?? Date.now() % 1_000_000);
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
