// An empty cell INDEX, OFFSET or INDIRECT picks reads as empty (#507), as the same cell written does:
// `INDEX(A1:A3,3)&"!"` is "!", where it was "0!". The generated check: each formula answers as the
// same formula with the picked reference written. Rerun with INDEX_EMPTY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { blankChosen } from "../../src/engine/blankChoice.ts";

const GRID: (string | number)[][] = [
  [3, "txt", ""],
  ["x", "", ""],
  ["", "=1/0", ""],
  [4, "TRUE", ""],
  ["", "=A1*7", ""],
];
const below = (formula: string) => valueBelow(GRID, formula);

describe("the issue's formulas", () => {
  it("read an empty cell INDEX picks as empty", () => {
    assert.equal(below('=INDEX(A1:A3,3)&"!"'), "!");
    assert.equal(below('=INDEX(A3,1,1)&"!"'), "!");
    assert.equal(below('=INDEX(A3,0,0)&"!"'), "!");
    assert.equal(below('=INDEX(A1:A3,3)=""'), true);
    assert.equal(below("=ISBLANK(INDEX(A1:A3,3))"), true);
    assert.equal(below("=COUNTA(INDEX(A1:A3,3))"), 0);
    assert.equal(below("=COUNTBLANK(INDEX(A1:A3,3))"), 1);
    assert.equal(below("=ISNUMBER(INDEX(A1:A3,3))"), false);
  });

  it("through a choosing call, an area of a union and another sheet's reference", () => {
    assert.equal(below('=IF(TRUE,INDEX(A1:A3,3))&"!"'), "!");
    assert.equal(below('=IF(TRUE,OFFSET(A3,0,0))&"!"'), "!");
    assert.equal(below('=CHOOSE(2,A1,INDEX(C1:C5,2))&"!"'), "!");
    assert.equal(below('=INDEX((A1:A3,C1:C3),1,1,2)&"!"'), "!");
  });
});

describe("a position holding a draw", () => {
  it("keeps the blank cell it picks, decided when the call is evaluated", () => {
    assert.equal(below('=INDEX(A1:A3,RAND()*0+3)&"!"'), "!");
  });
});

describe("what stays as it was", () => {
  it("a filled cell, a picked error, a whole formula and a table", () => {
    assert.equal(below('=INDEX(A1:A3,1)&"!"'), "3!");
    assert.equal(below('=INDEX(A1:A3,9)&"!"'), "#REF!");
    assert.equal(below("=INDEX(A1:A3,3)"), 0);
    assert.equal(below('=INDEX({1,2},2)&"!"'), "2!");
  });
});

const reader = (empty: string[], picked: string | null) => ({
  evaluate: () => 0,
  isCellEmpty: (cell: string) => empty.includes(cell),
  isBuiltIn: () => true,
  mayAnswerTable: () => false,
  referenceOf: () => picked,
});

describe("blankChosen", () => {
  it("follows a reference call to the empty cell it picks", () => {
    assert.equal(blankChosen("INDEX(A1:A3,3)", reader(["A3"], "A3")), "A3");
    assert.equal(blankChosen("(OFFSET(A1,2,0))", reader(["A3"], "A3")), "A3");
    assert.equal(blankChosen('INDIRECT("A3")', reader(["A3"], "A3")), "A3");
  });

  it("answers null for a filled cell, a range, an error code, no resolver and other calls", () => {
    assert.equal(blankChosen("INDEX(A1:A3,1)", reader(["A3"], "A1")), null);
    assert.equal(blankChosen("INDEX(A1:B3,3,0)", reader(["A3", "B3"], "A3:B3")), null);
    assert.equal(blankChosen("INDEX(A1:A3,9)", reader([], "#REF!")), null);
    assert.equal(blankChosen("INDEX(A1:A3,3)", { ...reader(["A3"], "A3"), referenceOf: undefined }), null);
    assert.equal(blankChosen("INDEX(A1:A3,3)+1", reader(["A3"], "A3")), null);
    assert.equal(blankChosen("SUM(A3)", reader(["A3"], "A3")), null);
    assert.equal(blankChosen("", reader([], null)), null);
  });
});

const CALLS: readonly (readonly [string, string])[] = [
  ["INDEX(A1:A5,3)", "A3"],
  ["INDEX(A1:A5,2)", "A2"],
  ["INDEX(A1:C5,2,2)", "B2"],
  ["INDEX(C1:C5,4)", "C4"],
  ["INDEX(A5,1,1)", "A5"],
  ["OFFSET(A1,4,0)", "A5"],
  ['INDIRECT("C3")', "C3"],
  ["IF(TRUE,INDEX(C1:C5,2))", "C2"],
  ["CHOOSE(2,A1,OFFSET(B1,1,0))", "B2"],
  ["INDEX((A1:A5,C1:C5),2,1,2)", "C2"],
];
const USES = [
  "=#",
  '=#&"!"',
  "=ISBLANK(#)",
  "=COUNTA(#)",
  "=COUNTBLANK(#)",
  "=ISNUMBER(#)",
  "=ISTEXT(#)",
  "=LEN(#)",
  '=#=""',
  '=T(#)&"!"',
  "=N(#)",
  "=#&#",
  '=IF(#="","e","n")',
];

const GENERATED_FORMULAS = 150;
const baseSeed = Number(process.env["INDEX_EMPTY_SEED"] ?? Date.now() % 1_000_000);

describe(`a picked cell reads as the reference written (seed ${baseSeed})`, () => {
  it("over generated calls and the formulas around them", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const [call, reference] = pick(random, CALLS);
      const use = pick(random, USES);
      const formula = use.replaceAll("#", call);
      assert.deepEqual(below(formula), below(use.replaceAll("#", reference)), `seed ${baseSeed}: ${formula}`);
    });
  });
});
