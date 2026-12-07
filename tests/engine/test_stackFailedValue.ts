// HSTACK, VSTACK and EXPAND given a calculation that fails answer as the same error written as a value
// (`1/0` throws where `NA()` answers): one value that is an error is the whole answer
// (stack-scalar-error-excel.json, error-order-rest-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";

const ROWS = [
  [1, 2],
  [3, 4],
];

describe("a failed calculation in HSTACK, VSTACK and EXPAND", () => {
  it("is the whole answer of HSTACK and VSTACK, as Excel records for VSTACK(7,1/0)", () => {
    assert.deepEqual(spilledBeside("=HSTACK(A1:A2,1/0)", ROWS), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside('=VSTACK(A1:B1,"a"+1)', ROWS), [["#VALUE!"]]);
  });

  it("is EXPAND's whole answer when it is the whole array, as Excel records for a cell holding one", () => {
    assert.deepEqual(spilledBeside("=EXPAND(1/0,2,2)", ROWS), [["#DIV/0!"]]);
  });

  it("answers as the error value written in its place", () => {
    [
      ["1/0", "#DIV/0!"],
      ["SQRT(-1)", "#NUM!"],
      ['"a"+1', "#VALUE!"],
    ].forEach(([failing = "", error = ""]) => {
      assert.deepEqual(spilledBeside(`=HSTACK(A1:A2,${failing})`, ROWS), spilledBeside(`=HSTACK(A1:A2,${error})`, ROWS), failing);
      assert.deepEqual(spilledBeside(`=VSTACK(${failing},A1:B2)`, ROWS), spilledBeside(`=VSTACK(${error},A1:B2)`, ROWS), failing);
    });
  });
});

describe("the functions that read the value whole", () => {
  it("still answer the error itself", () => {
    assert.deepEqual(spilledBeside("=FILTER(1/0,A1:A2>0)", ROWS), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=SORTBY(A1:B2,1/0)", ROWS), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=TAKE(1/0,1)", ROWS), [["#DIV/0!"]]);
  });
});
