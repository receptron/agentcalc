// SEQUENCE reads an empty rows argument as 1, as it does the other three: SEQUENCE(,3) is one row.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";

describe("SEQUENCE with arguments left empty", () => {
  it("reads an empty rows argument as 1", () => {
    assert.deepEqual(spilledBeside("=SEQUENCE(,3)", [[0]]), [[1, 2, 3]]);
    assert.deepEqual(spilledBeside("=SEQUENCE(,)", [[0]]), [[1]]);
    assert.deepEqual(spilledBeside("=SEQUENCE(,2,10,5)", [[0]]), [[10, 15]]);
  });

  it("answers as before when rows is given", () => {
    assert.deepEqual(spilledBeside("=SEQUENCE(2,,5)", [[0]]), [[5], [6]]);
    assert.deepEqual(spilledBeside("=SEQUENCE(0)", [[0]]), [["#CALC!"]]);
    assert.deepEqual(spilledBeside('=SEQUENCE("x")', [[0]]), [["#VALUE!"]]);
  });
});
