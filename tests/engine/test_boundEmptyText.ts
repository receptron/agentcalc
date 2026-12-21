/**
 * A bound cell of LINPROG, MILP, QUADPROG, LSQ.LINEAR, MINIMIZE and MINIMIZE.SCALAR: a blank cell is no bound, and
 * a cell holding empty text (`=""`) is text that is not a number, so #VALUE!. ISTEXT calls it text and ISBLANK
 * does not call it blank. A "" written in the formula, or passed on by a call, is that text too.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { isBlankBound, referenceBlanksMarked } from "../../src/engine/functions/boundBlank.ts";
import { boundsArg, boundValue } from "../../src/engine/functions/linear-program-args.ts";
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

  it("is #VALUE! through IF or CHOOSE answering the reference, and through a call passing it on", () => {
    assert.equal(answers("=LINPROG({-1}, , , , , IF(TRUE, A1:B1, 0))", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=LINPROG({-1}, , , , , CHOOSE(1, A1:B1, 0))", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=LINPROG({-1}, , , , , IF(TRUE, TAKE(A1:B1, 1), 0))", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=LSQ.LINEAR({1;1}, {-2;3}, TAKE(A1:B1, 1, 1))", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=MINIMIZE.SCALAR(LAMBDA(x, (x+2)^2), TAKE(A1:B1, 1, 1), 5)", [EMPTY_TEXT, "5"]), '[["#VALUE!"]]');
    assert.equal(answers("=MAXIMIZE(LAMBDA(x, -(x+2)^2), 0, A1)", [EMPTY_TEXT]), '[["#VALUE!"]]');
  });

  it("keeps a blank passed on by a call no bound", () => {
    assert.equal(answers("=LINPROG({-1}, , , , , IF(TRUE, TAKE(A1:B1, 1), 0))", ["", "5"]), "[[5,-5]]");
    assert.equal(answers("=LINPROG({-1}, , , , , IF(TRUE, A1:B1, 0))", ["", "5"]), "[[5,-5]]");
    assert.equal(answers("=LSQ.LINEAR({1;1}, {-2;3}, TAKE(A1:B1, 1, 1))", ["", "5"]), answers("=LSQ.LINEAR({1;1}, {-2;3})", [""]));
  });

  it('is #VALUE! as a "" written in the formula, in an array, or a cell\'s =""; "-inf" or leaving the side out is no bound', () => {
    assert.equal(answers('=LINPROG({-1}, , , , , {"-inf", 5})', [""]), answers("=LINPROG({-1}, , , , , A1:B1)", ["", "5"]));
    assert.equal(answers("=LSQ.LINEAR({1;1}, {-2;3}, A1)", [""]), answers("=LSQ.LINEAR({1;1}, {-2;3})", [""]));
  });
});

/** Each function with BOUND standing for one bound, and the word that is no bound on that side. Each program's answer with
 *  no bound differs from its answer with a bound of 0, so a blank read as 0 shows. */
const EVERY_READER: readonly (readonly [string, string])[] = [
  ["=LSQ.LINEAR({1;1}, {-2;-3}, BOUND)", '"-inf"'],
  ["=LSQ.LINEAR({1;1}, {2;3}, , BOUND)", '"inf"'],
  ["=LINPROG({1}, {-1}, {5}, , , BOUND)", '"-inf"'],
  ["=MILP({1}, {-1}, {5}, , , BOUND, 1)", '"-inf"'],
  ["=QUADPROG({2}, {4}, , , , , BOUND)", '"-inf"'],
  ["=MINIMIZE(LAMBDA(x, (x+2)^2), 0, BOUND)", '"-inf"'],
  ["=MAXIMIZE(LAMBDA(x, 0-(x-2)^2), 0, , BOUND)", '"inf"'],
  ['=MINIMIZE.SCALAR(LAMBDA(x, (x+2)^2), BOUND, "inf")', '"-inf"'],
  ['=MAXIMIZE.SCALAR(LAMBDA(x, 0-(x-2)^2), "-inf", BOUND)', '"inf"'],
];

/** Where a bound's empty text or blank comes from: the argument, and the cells A1 and B1 beside it. */
const EMPTY_TEXT_SOURCES: readonly (readonly [string, readonly string[]])[] = [
  ["A1", [EMPTY_TEXT]],
  ['""', [""]],
  ['{""}', [""]],
  ["TAKE(A1:B1, 1, 1)", [EMPTY_TEXT, "5"]],
  ["INDEX(A1:B1, 1, 1)", [EMPTY_TEXT, "5"]],
];
const BLANK_SOURCES: readonly (readonly [string, readonly string[]])[] = [
  ["A1", [""]],
  ["A1:A1", [""]],
  ["TAKE(A1:B1, 1, 1)", ["", "5"]],
  ["IF(TRUE, A1, 0)", [""]],
];

describe("every bound reader, from every source", () => {
  EVERY_READER.forEach(([template, noBound]) => {
    const at = (bound: string): string => template.replace("BOUND", bound);
    it(template, () => {
      const unbounded = answers(at(noBound), [""]);
      assert.notEqual(unbounded, answers(at("0"), [""]), "no bound and 0 must differ");
      EMPTY_TEXT_SOURCES.forEach(([bound, cells]) => assert.equal(answers(at(bound), cells), '[["#VALUE!"]]', `${bound} ${cells.join()}`));
      BLANK_SOURCES.forEach(([bound, cells]) => assert.equal(answers(at(bound), cells), unbounded, `${bound} ${cells.join()}`));
    });
  });
});

describe("isBlankBound", () => {
  it("is a blank element, and not empty text, a space, 0, FALSE or an error", () => {
    assert.equal(isBlankBound(BLANK_ELEMENT), true);
    ["", " ", 0, false, "inf", VALUE_ERROR].forEach((cell) => assert.equal(isBlankBound(cell), false, JSON.stringify(cell)));
  });
});

describe("referenceBlanksMarked", () => {
  it("marks each blank of a reference's grid and leaves the empty text at the recorded places, by reading order", () => {
    const grid = [
      ["", "a", ""],
      [1, "", ""],
    ];
    assert.deepEqual(referenceBlanksMarked(grid, new Set([2, 4])), [
      [BLANK_ELEMENT, "a", ""],
      [1, "", BLANK_ELEMENT],
    ]);
  });

  it("marks every blank without empty text, leaves the other cells, and an empty grid stays empty", () => {
    assert.deepEqual(referenceBlanksMarked([["", 0, false, " ", VALUE_ERROR]], new Set()), [[BLANK_ELEMENT, 0, false, " ", VALUE_ERROR]]);
    assert.deepEqual(referenceBlanksMarked([], new Set([0])), []);
    assert.deepEqual(referenceBlanksMarked([[""]], new Set([5])), [[BLANK_ELEMENT]]);
  });
});

describe("boundValue and boundsArg", () => {
  it("reads a blank as no bound and empty text as #VALUE!, beside numbers, words and ±1E+308", () => {
    assert.equal(boundValue(BLANK_ELEMENT, -Infinity), -Infinity);
    assert.equal(boundValue("", -Infinity), VALUE_ERROR);
    assert.equal(boundValue(" ", Infinity), VALUE_ERROR);
    assert.equal(boundValue("abc", Infinity), VALUE_ERROR);
    assert.equal(boundValue(" -INF ", Infinity), -Infinity);
    assert.equal(boundValue(1e308, -Infinity), Infinity);
    assert.equal(boundValue(-1e308, Infinity), -Infinity);
    assert.equal(boundValue(-2, Infinity), -2);
  });

  it("pads a lone lower bound with no upper, and a lone empty text is #VALUE!", () => {
    assert.deepEqual(boundsArg([[3]], 2, boundValue), [
      { lower: 3, upper: Infinity },
      { lower: 3, upper: Infinity },
    ]);
    assert.deepEqual(boundsArg([[BLANK_ELEMENT]], 1, boundValue), [{ lower: -Infinity, upper: Infinity }]);
    assert.equal(boundsArg([[""]], 1, boundValue), VALUE_ERROR);
    assert.equal(boundsArg([[BLANK_ELEMENT, ""]], 1, boundValue), VALUE_ERROR);
  });
});
