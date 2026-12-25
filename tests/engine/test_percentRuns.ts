// A run of postfix `%` on one operand is one bracket dividing by 100 once per `%` (`(1/100/100)`), where it was a bracket
// per `%`, nested as deep as the run: a run of a thousand overflowed the stack (#ERROR!, #502). Excel accepts such a run
// within a formula's length, and divides left to right, as the run does here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { percentAsDivision } from "../../src/engine/percentOperator.ts";
import { flushedSubnormal } from "../../src/engine/subnormalFlush.ts";

// A run longer than the nested form's depth could take, inside Excel's longest formula.
const LONG_RUN = 3000;
const PERCENT_DIVISOR = 100;
const RUNS = [1, 2, 3, 7, 40, 160, 400];
const OPERANDS = ["1", "5E300", "-2.5", "A2", '"7"', "(1+2)", "SUM(A2,3)", "1E-300", "0"];
const CELL_VALUE = 4;
// A run long enough to nest deep, whose answer on 5E300 is still far from 0.
const LONG_NONZERO_RUN = 160;

/** A1's answer on a sheet holding `formula` there and A2 below it. */
function answerOf(formula: string): CellValue | undefined {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }], [{ v: CELL_VALUE }]] }]);
  return sheet?.data[0]?.[0];
}

/** `value` divided by 100 `count` times, one division after another, a subnormal answer read as 0 as the engine reads it. */
const dividedInTurn = (value: number, count: number): number =>
  flushedSubnormal(Array.from({ length: count }).reduce<number>((at) => at / PERCENT_DIVISOR, value));

const operandValue = (operand: string): number => ({ A2: CELL_VALUE, '"7"': 7, "(1+2)": 3, "SUM(A2,3)": CELL_VALUE + 3 })[operand] ?? Number(operand);

describe("a run of postfix %", () => {
  it("answers a run of thousands, which overflowed the stack", () => {
    assert.equal(answerOf(`=1${"%".repeat(LONG_RUN)}`), 0);
    assert.equal(answerOf(`=SUM(1E300${"%".repeat(LONG_RUN)},2)`), 2);
  });

  it("divides its operand by 100 once per %, left to right", () => {
    OPERANDS.forEach((operand) =>
      RUNS.forEach((run) => assert.equal(answerOf(`=${operand}${"%".repeat(run)}`), dividedInTurn(operandValue(operand), run), `${operand} with ${run} %`)),
    );
    assert.notEqual(answerOf(`=5E300${"%".repeat(LONG_NONZERO_RUN)}`), 0);
  });

  it("binds tighter than ^ and a leading minus, a run as one %", () => {
    assert.equal(answerOf("=2^50%%"), 2 ** dividedInTurn(50, 2));
    assert.equal(answerOf("=-50%%"), -dividedInTurn(50, 2));
    assert.equal(answerOf("=A2%%*2"), dividedInTurn(CELL_VALUE, 2) * 2);
  });

  it("keeps an error operand's error and a run after no operand malformed", () => {
    assert.equal(answerOf("=#N/A%%"), "#N/A");
    assert.equal(answerOf("=(1/0)%%"), "#DIV/0!");
    assert.equal(answerOf("=%%"), "#ERROR!");
  });

  it("flattens only a % whose operand is the bracket the % before it wrote, holding no range chain but a whole reference", () => {
    assert.equal(percentAsDivision(":1%%"), "((:1/100)/100)");
    assert.equal(percentAsDivision("A1:B2%%"), "(A1:B2/100/100)");
    assert.equal(percentAsDivision('2^:"7"%%'), '2^(:("7"/100)/100)');
    assert.equal(percentAsDivision('":"%%'), '(":"/100/100)');
    const malformed: [string, CellValue][] = [
      ['=2^:"7"%%', "#NAME?"],
      ["=:1%%", "((:1/100)/100)"],
      ["=1::3%%", "((1::3/100)/100)"],
      ["=A2:%%", "#ERROR!"],
    ];
    malformed.forEach(([formula, answer]) => assert.equal(answerOf(formula), answer, formula));
  });
});
