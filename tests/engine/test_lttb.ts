// LTTB: worked examples and refusals. Reference values are in test_lttbReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";

const X = "{0;1;2;3;4;5;6;7;8;9}";
const Y = "{0;1;4;2;2;4;1;0;1;4}";

describe("LTTB", () => {
  it("keeps the first and last points and the peak of each bucket", () => {
    assert.deepEqual(spilledBeside(`=LTTB(${X}, ${Y}, 4)`, [[0]]), [
      [0, 0],
      [2, 4],
      [7, 0],
      [9, 4],
    ]);
    assert.deepEqual(spilledBeside(`=LTTB(${X}, ${Y}, 2)`, [[0]]), [
      [0, 0],
      [9, 4],
    ]);
  });

  it("answers every point when n reaches their number", () => {
    const everyPoint = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((x, at) => [x, [0, 1, 4, 2, 2, 4, 1, 0, 1, 4][at]]);
    assert.deepEqual(spilledBeside(`=LTTB(${X}, ${Y}, 11)`, [[0]]), everyPoint);
  });

  it("refuses a count below 2 or not whole, x out of order, unequal lengths and text", () => {
    expectAll([
      [`=LTTB(${X}, ${Y}, 1)`, "#NUM!"],
      [`=LTTB(${X}, ${Y}, 2.5)`, "#NUM!"],
      ["=LTTB({2;1;3}, {1;2;3}, 2)", "#NUM!"],
      ["=LTTB({1;2;3}, {1;2}, 2)", "#VALUE!"],
      ['=LTTB({1;"a";3}, {1;2;3}, 2)', "#VALUE!"],
      ["=LTTB({1,2;3,4}, {1;2;3;4}, 2)", "#VALUE!"],
      ['=LTTB({1;2;3}, {1;2;3}, "x")', "#VALUE!"],
    ]);
    assert.deepEqual(spilledBeside("=LTTB(A1:A3, {1;2;3}, 2)", [[1], [""], [3]]), [["#VALUE!"]]);
  });

  it("reads a row beside a column, and its arguments in order", () => {
    assert.deepEqual(spilledBeside("=LTTB({0,1,2,3}, {1;3;2;5}, 3)", [[0]]), [
      [0, 1],
      [2, 2],
      [3, 5],
    ]);
    expectAll([
      ["=LTTB(NA(), 1/0, 2)", "#N/A"],
      ["=LTTB({1;2;3}, {1;2}, NA())", "#VALUE!"],
      ["=LTTB({3;2;1}, {1;2;3}, NA())", "#N/A"],
    ]);
  });
});
