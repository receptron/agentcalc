// MODE.MULT as Microsoft documents it: every value that occurs most often (at least twice), in the
// order each first occurs, spilled down a column; #N/A when no value repeats.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeMode, computeModes } from "../../src/engine/functions/statistical-math.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";

describe("computeModes", () => {
  it("answers every most frequent value in the order each first occurs", () => {
    assert.deepEqual(computeModes([1, 2, 2, 3, 3, 4]), [2, 3]);
    assert.deepEqual(computeModes([3, 1, 3, 1]), [3, 1]);
    assert.deepEqual(computeModes([5, 5, 5, 6, 6]), [5]);
  });

  it("is #N/A when no value repeats, or for no values", () => {
    assert.equal(computeModes([1, 2, 3]), NA_ERROR);
    assert.equal(computeModes([]), NA_ERROR);
    assert.equal(computeModes(Array.from({ length: 200_000 }, (_, index) => index)), NA_ERROR);
  });

  it("agrees with MODE on the first of them", () => {
    [
      [1, 2, 2, 3, 3, 4],
      [3, 1, 3, 1],
      [7, 7, 2],
    ].forEach((values) => {
      const modes = computeModes(values);
      assert.equal(computeMode(values), Array.isArray(modes) ? modes[0] : modes);
    });
  });
});

describe("MODE.MULT through the engine", () => {
  it("spills the modes down a column", () => {
    assert.deepEqual(spilledBeside("=MODE.MULT(A1:A6)", [[1], [2], [2], [3], [3], [4]]), [[2], [3]]);
    assert.deepEqual(spilledBeside("=MODE.MULT(A1:A3)", [[1], [2], [3]]), [["#N/A"]]);
  });

  it("reads values written directly as MODE does", () => {
    assert.equal(formulaValue("=MODE.MULT(1,2,2)"), 2);
    assert.equal(formulaValue("=MODE.MULT(1/0,2,2)"), "#DIV/0!");
  });
});
