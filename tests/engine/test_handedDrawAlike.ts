// A draw handed by name to a helper that calls it (`REDUCE(1,{100},RANDBETWEEN)`) answers anew each time, as a draw
// written as a call does, so a catcher's probe does not calculate it ahead of the catcher's own calculation.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen, type BlankChoiceReader } from "../../src/engine/blankChoice.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";

const HANDED = "REDUCE(1,{100},RANDBETWEEN)";
const DIRECT = "RANDBETWEEN(1,100)";

describe("blankChosen and a draw handed to a helper", () => {
  const asked: string[] = [];
  const reader: BlankChoiceReader = {
    evaluate: (text: string): FormulaValue => (asked.push(text), 1),
    isCellEmpty: (ref: string) => ref === "B1",
    isBuiltIn: (name: string) => ["IF", "IFERROR", "REDUCE", "SCAN", "MAP", "SUM", "RANDBETWEEN", "RAND"].includes(name),
    mayAnswerTable: () => false,
  };

  it("calculates no deciding argument that hands a draw to a helper", () => {
    [`IFERROR(${HANDED},B1)`, `IF(${HANDED}>50,B1)`, "IF(SUM(MAP({1;2},{3;4},RANDBETWEEN)),B1)", "IFERROR(SCAN(0,{1},RAND),B1)"].forEach((text) => {
      asked.length = 0;
      assert.equal(blankChosen(text, reader), null, text);
      assert.deepEqual(asked, [], text);
    });
  });

  it("still calculates one handing a function that answers alike", () => {
    asked.length = 0;
    assert.equal(blankChosen("IF(SUM(MAP({1;2},{3;4},SUM)),B1)", reader), "B1");
    assert.deepEqual(asked, ["SUM(MAP({1;2},{3;4},SUM))"]);
  });
});

const SHEET = {
  name: "S",
  data: [
    [{ v: 1 }, { v: 4 }],
    [{ v: 2 }, { v: 2 }],
    [{ v: 4 }, { v: 1 }],
  ],
};
const answerOf = (formula: string): unknown => valuesOn([SHEET], [formula])[0];

describe("a catcher around a choice deciding by a handed draw", () => {
  it("draws once, in written order, as LET binds the draw", () => {
    const formula = `=IFERROR(INDEX(IF(TRUE,IF(${HANDED}/0,1,4),0),1),42)&"|"&RAND()`;
    assert.equal(answerOf(formula), answerOf(`=LET(d,${HANDED},IFERROR(INDEX(IF(TRUE,IF(d/0,1,4),0),1),42))&"|"&RAND()`));
    assert.equal(answerOf(formula), answerOf(formula.replaceAll(HANDED, DIRECT)));
  });
});

const BLANK_SHEET = { name: "S", data: [[{ v: 1 }], [{}], [{}]] };
const blankAnswerOf = (formula: string): unknown => valuesOn([BLANK_SHEET], [formula])[0];

describe("a nested catcher over a choice deciding by a handed draw", () => {
  it("keeps the blank the choice answers, as the direct draw and LET do", () => {
    const formula = `=ISBLANK(IFERROR(IF(${HANDED},A2,A1),RAND()))`;
    assert.equal(blankAnswerOf(formula), true);
    assert.equal(blankAnswerOf(formula.replace(HANDED, DIRECT)), true);
    assert.equal(blankAnswerOf(`=LET(d,${HANDED},ISBLANK(IFERROR(IF(d,A2,A1),RAND())))`), true);
  });
});
