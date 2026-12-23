// answeredNumbers: what CURVEFIT's and ODE.SOLVE's LAMBDAs answer, read as numbers before each applies its own count rule.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answeredNumbers } from "../../src/engine/functions/lambda-numbers.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

describe("answeredNumbers", () => {
  it("reads a number, a row, a column or a grid in reading order", () => {
    assert.deepEqual(answeredNumbers(2), [2]);
    assert.deepEqual(answeredNumbers([[1, 2, 3]]), [1, 2, 3]);
    assert.deepEqual(answeredNumbers([[1], [2]]), [1, 2]);
    assert.deepEqual(
      answeredNumbers([
        [1, 2],
        [3, 4],
      ]),
      [1, 2, 3, 4],
    );
  });

  it("answers the answer's own error, or its first error cell, before anything else", () => {
    assert.equal(answeredNumbers(NA_ERROR), NA_ERROR);
    assert.equal(answeredNumbers([["a", DIV_ZERO_ERROR, NA_ERROR]]), DIV_ZERO_ERROR);
  });

  it("is #VALUE! for any cell that is no number and no error", () => {
    const notNumbers: FormulaValue[] = [[[1, "2"]], [[true]], [[1, ""]], "x", false];
    notNumbers.forEach((value) => assert.equal(answeredNumbers(value), VALUE_ERROR));
  });
});
