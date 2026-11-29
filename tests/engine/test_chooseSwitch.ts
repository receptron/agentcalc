// CHOOSE and SWITCH (#222) were #NAME?. Only the chosen argument is evaluated, so an error in another
// one never reaches the answer.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chosenPosition, isSwitchMatch, switchCases } from "../../src/engine/functions/choose-math.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

describe("chosenPosition", () => {
  it("truncates the index and counts from 1", () => {
    assert.equal(chosenPosition(1, 3), 0);
    assert.equal(chosenPosition(3.9, 3), 2);
  });

  it("is #VALUE! below 1 or past the count", () => {
    [0, 0.9, -1, 4, Number.NaN].forEach((index) => assert.equal(chosenPosition(index, 3), VALUE_ERROR, String(index)));
  });
});

describe("isSwitchMatch", () => {
  it("compares texts without case and other kinds as themselves", () => {
    assert.equal(isSwitchMatch("abc", "ABC"), true);
    assert.equal(isSwitchMatch(2, 2), true);
    assert.equal(isSwitchMatch(true, true), true);
    assert.equal(isSwitchMatch("a", "b"), false);
  });

  it("never matches across kinds", () => {
    assert.equal(isSwitchMatch("10", 10), false);
    assert.equal(isSwitchMatch(1, true), false);
    assert.equal(isSwitchMatch(0, ""), false);
    assert.equal(isSwitchMatch(NA_ERROR, NA_ERROR), false);
  });
});

describe("switchCases", () => {
  it("pairs the arguments after the expression, an odd one left being the default", () => {
    assert.deepEqual(switchCases(3), { pairs: [{ valueAt: 1, resultAt: 2 }], defaultAt: undefined });
    assert.deepEqual(switchCases(4), { pairs: [{ valueAt: 1, resultAt: 2 }], defaultAt: 3 });
    assert.deepEqual(switchCases(5).pairs.length, 2);
    assert.equal(switchCases(5).defaultAt, undefined);
  });
});

describe("CHOOSE and SWITCH in a sheet", () => {
  const rows = [[2, "b", "=1/0"]];

  it("CHOOSE picks the argument and evaluates only it", () => {
    assert.equal(valueBelow(rows, '=CHOOSE(A1,"x",B1)'), "b");
    assert.equal(valueBelow(rows, "=CHOOSE(1,A1+1,C1)"), 3);
    assert.equal(valueBelow(rows, '=CHOOSE(2,"ok",C1)'), "#DIV/0!");
    assert.equal(valueBelow(rows, '=CHOOSE(3,"x","y")'), "#VALUE!");
    assert.equal(valueBelow(rows, '=CHOOSE(C1,"x")'), "#DIV/0!");
  });

  it("SWITCH answers the first match, the default, or #N/A", () => {
    assert.equal(valueBelow(rows, '=SWITCH(A1,1,"one",2,"two","other")'), "two");
    assert.equal(valueBelow(rows, '=SWITCH(B1,"B","bee")'), "bee");
    assert.equal(valueBelow(rows, '=SWITCH(9,1,"one","dflt")'), "dflt");
    assert.equal(valueBelow(rows, '=SWITCH(9,1,"one")'), "#N/A");
    assert.equal(valueBelow(rows, '=SWITCH(TRUE,A1>1,"big","small")'), "big");
  });

  it("SWITCH answers an error in the expression or in a value it reaches, not past a match", () => {
    assert.equal(valueBelow(rows, '=SWITCH(C1,1,"a")'), "#DIV/0!");
    assert.equal(valueBelow(rows, '=SWITCH(1,C1,"a")'), "#DIV/0!");
    assert.equal(valueBelow(rows, '=SWITCH(1,1,"a",C1,"b")'), "a");
  });
});

describe("argument limits", () => {
  const args = (count: number): string => Array.from({ length: count }, (_, i) => (i === 0 ? "1" : String(i % 2))).join(",");

  it("take 254 arguments for SWITCH and 255 for CHOOSE, as Excel does", () => {
    assert.equal(valueBelow([[1]], `=SWITCH(${args(254)})`), 0);
    assert.notEqual(valueBelow([[1]], `=SWITCH(${args(255)})`), 0);
    assert.equal(valueBelow([[1]], `=CHOOSE(${args(255)})`), 1);
  });
});
