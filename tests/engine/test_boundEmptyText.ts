/**
 * A bound cell of LINPROG, MILP, QUADPROG, LSQ.LINEAR, MINIMIZE and MINIMIZE.SCALAR: a blank cell is no bound, and
 * a cell holding empty text (`=""`) is text that is not a number, so #VALUE!. ISTEXT calls it text and ISBLANK
 * does not call it blank. A "" written in the formula is a blank written there, no bound, as before.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyTextAsError } from "../../src/engine/functions/emptyTextAsError.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const EMPTY_TEXT = '=""';
const answers = (formula: string, cells: readonly string[]): string => JSON.stringify(spilledBeside(formula, [[...cells]]));

/** A formula reading A1 (and B1) as bounds, and its answer with A1 blank. */
const CASES: readonly (readonly [string, string])[] = [
  ["=LSQ.LINEAR({1;1}, {-2;3}, A1)", "[[0.5000000000000002],[3.5355339059327378]]"],
  ["=LINPROG({-1}, , , , , A1:B1)", "[[5,-5]]"],
  ["=MILP({-1}, , , , , A1:B1, 1)", "[[5,-5]]"],
  ["=QUADPROG({2}, {4}, , , , , A1)", "[[-2,-4]]"],
  ["=MINIMIZE(LAMBDA(x, (x+2)^2), 0, A1)", "[[-2.000000000000001,7.888609052210118e-31,116]]"],
];

describe("a bound holding empty text", () => {
  CASES.forEach(([formula, blankAnswer]) => {
    it(formula, () => {
      assert.equal(answers(formula, [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
      assert.equal(answers(formula, ["", "5"]), blankAnswer);
    });
  });

  it("is #VALUE! beside a blank in one range, whichever cell holds it", () => {
    assert.equal(answers("=LINPROG({-1}, , , , , A1:B1)", ["", EMPTY_TEXT]), '[["#VALUE!"]]');
    assert.equal(answers("=LINPROG({-1}, , , , , A1:B1)", [EMPTY_TEXT, ""]), '[["#VALUE!"]]');
  });

  it("is #VALUE! as an interval end of MINIMIZE.SCALAR", () => {
    assert.equal(answers("=MINIMIZE.SCALAR(LAMBDA(x, (x+2)^2), A1, B1)", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
  });

  it("is #VALUE! through IF or CHOOSE answering the reference, and not through a call answering a table", () => {
    assert.equal(answers("=LINPROG({-1}, , , , , IF(TRUE, A1:B1, 0))", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=LINPROG({-1}, , , , , CHOOSE(1, A1:B1, 0))", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=LINPROG({-1}, , , , , IF(TRUE, TAKE(A1:B1, 1), 0))", [EMPTY_TEXT, "5"]), "[[5,-5]]");
    assert.equal(answers("=MAXIMIZE(LAMBDA(x, -(x+2)^2), 0, A1)", [EMPTY_TEXT]), '[["#VALUE!"]]');
  });

  it('leaves a "" written in the formula no bound, as a blank cell is', () => {
    assert.equal(answers("=LINPROG({-1}, , , , , A1:B1)", ["", "5"]), answers('=LINPROG({-1}, , , , , {"", 5})', [""]));
    assert.equal(answers('=LSQ.LINEAR({1;1}, {-2;3}, "")', [""]), answers("=LSQ.LINEAR({1;1}, {-2;3})", [""]));
  });
});

describe("emptyTextAsError", () => {
  it("makes the cells at the empty-text places #VALUE!, by reading order, and leaves the rest", () => {
    const grid = [
      ["", "a", ""],
      [1, "", ""],
    ];
    assert.deepEqual(emptyTextAsError(grid, new Set([2, 4])), [
      ["", "a", VALUE_ERROR],
      [1, VALUE_ERROR, ""],
    ]);
  });

  it("returns the grid itself when no cell holds empty text, and an empty grid as it is", () => {
    const grid = [["", 0, false]];
    assert.equal(emptyTextAsError(grid, new Set()), grid);
    assert.deepEqual(emptyTextAsError([], new Set([0])), []);
  });
});
