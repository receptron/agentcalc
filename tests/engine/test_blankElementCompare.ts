// A blank array element (blankElement.ts) standing as a whole side of a comparison compares as a blank cell
// does: 0 beside a number, FALSE beside a logical, "" beside text (blankOperands.ts). The generated check
// over sheets is in test_blankElementText.ts, whose readers include comparisons.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankElementCallsAsZero, isBlankElementOperand } from "../../src/engine/blankOperands.ts";
import { answersOn, type GeneratedSheet } from "./blankElementTextCases.ts";

describe("isBlankElementOperand", () => {
  it("takes the written blank element, perhaps in brackets, as a blank side", () => {
    ["ARRAY.BLANK()", " ARRAY.BLANK() ", "(ARRAY.BLANK())", "((ARRAY.BLANK()))"].forEach((side) => assert.equal(isBlankElementOperand(side), true, side));
  });
  it("takes anything more or less as no blank side", () => {
    ["", "(0)", "ARRAY.BLANK()+1", '"ARRAY.BLANK()"', "A1", "-ARRAY.BLANK()", '(ARRAY.BLANK())&""'].forEach((side) =>
      assert.equal(isBlankElementOperand(side), false, side),
    );
  });
});

describe("blankElementCallsAsZero", () => {
  const cases: [string, string][] = [
    ["ARRAY.BLANK()", "(0)"],
    ["ARRAY.BLANK()+ARRAY.BLANK()", "(0)+(0)"],
    ['"ARRAY.BLANK()"&ARRAY.BLANK()', '"ARRAY.BLANK()"&(0)'],
    ['"a\\"ARRAY.BLANK()"', '"a\\"ARRAY.BLANK()"'],
    ["(1)=2", "(1)=2"],
    ["", ""],
  ];
  cases.forEach(([written, read]) => it(written || "(empty)", () => assert.equal(blankElementCallsAsZero(written), read)));
});

const FIXED: GeneratedSheet = { cells: [1, "", 3, "", "a"], keys: [1, 2, 3, 4, 5] };

describe("a blank element compared", () => {
  const cases: [string, unknown[]][] = [
    ['=INDEX(A1:A5,{2})=""', [true]],
    ['=""=INDEX(A1:A5,{2})', [true]],
    ["=INDEX(A1:A5,{2})=0", [true]],
    ["=INDEX(A1:A5,{2})=FALSE", [true]],
    ["=INDEX(A1:A5,{2})=TRUE", [false]],
    ['=INDEX(A1:A5,{2})<>""', [false]],
    ['=INDEX(A1:A5,{2})<"a"', [true]],
    ['=INDEX(A1:A5,{2})>"a"', [false]],
    ["=INDEX(A1:A5,{2})>-1", [true]],
    ['=(INDEX(A1:A5,{2}))=""', [true]],
    ['=((INDEX(A1:A5,{2})))=""', [true]],
    ['=""<>((INDEX(A1:A5,{2})))', [false]],
    ['=(INDEX(A1:A5,{2})="")&"x"', ["TRUEx"]],
    ["=INDEX(A1:A5,{2})=INDEX(A1:A5,{4})", [true]],
    ['=INDEX(SORT(A1:A3),3)=""', [true]],
    ['=SORT(A1:A3)=""', [false, false, true]],
    ["=SORT(A1:A3)<>0", [true, true, false]],
    ['=IF(INDEX(A1:A5,{2})="","e","n")', ["e"]],
    ['=INDEX(A1:A5,{2})*1=""', [false]],
    ['=INDEX(A1:A5,{2})&""=""', [true]],
    ["=INDEX(A1:A5,{2})+1", [1]],
    ['="ARRAY.BLANK()"&INDEX(A1:A5,{2})', ["ARRAY.BLANK()"]],
  ];
  const answers = answersOn(
    FIXED,
    cases.map(([formula, expected]) => ({ formula, spill: expected.length })),
  );
  cases.forEach(([formula, expected], at) => it(formula, () => assert.deepEqual(answers[at], expected)));
});
