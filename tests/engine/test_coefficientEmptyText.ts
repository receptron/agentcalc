/**
 * A coefficient of LINPROG, MILP, QUADPROG, NNLS and LSQ.LINEAR is a number: a blank cell is 0, and text is
 * #VALUE!, empty text (`=""`) included, which ISTEXT calls text and ISBLANK does not call blank.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";

const EMPTY_TEXT = '=""';
const answers = (formula: string, cell: string): string => JSON.stringify(spilledBeside(formula, [[cell, 1, 2]]));

const CASES: readonly (readonly [string, string])[] = [
  ["=NNLS(A1:B1, C1)", "[[0],[2],[0]]"],
  ["=LSQ.LINEAR(B1, A1)", "[[0],[0]]"],
  ["=LINPROG(A1:B1, {1,1}, C1)", "[[0,0,0]]"],
  ["=MILP({1}, A1, B1, , , , 1)", "[[0,0]]"],
  ["=QUADPROG({1,0;0,1}, A1:B1)", "[[0,0,0]]"],
];

describe("a coefficient holding empty text", () => {
  CASES.forEach(([formula, blankAnswer]) => {
    it(formula, () => {
      assert.equal(answers(formula, EMPTY_TEXT), '[["#VALUE!"]]');
      assert.equal(answers(formula, ""), blankAnswer);
    });
  });

  it("is #VALUE! inside an array constant, where a blank cannot be written", () => {
    assert.equal(answers('=NNLS({"",1}, 2)', ""), '[["#VALUE!"]]');
  });
});
