import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { argumentStarts } from "../../src/engine/argumentStarts.ts";

describe("argumentStarts", () => {
  it("finds where each argument of one call starts, past its spaces", () => {
    const cases: readonly (readonly [string, number[]])[] = [
      ["IF(A1,1,2)", [3, 6, 8]],
      ["IF( A1 ,  1,2)", [4, 10, 12]],
      ["F()", [2]],
      ["IF(,,)", [3, 4, 5]],
      ["IFS(SUM(1,2)>0,{1,2},TRUE,3)", [4, 15, 21, 26]],
      ['IF(A1=",",B1,C1)', [3, 10, 13]],
      ["CHOOSE(INDEX(A1:B2,1,[1]),1,2)", [7, 26, 28]],
      ["SWITCH((1,2),1,2)", [7, 13, 15]],
    ];
    cases.forEach(([call, starts]) => assert.deepEqual(argumentStarts(call), starts, call));
  });

  it("answers null for text that is not one call and nothing after it", () => {
    ["", "A1", "(IF(A1,1,2))", "IF(A1,1,2)+1", "IF(A1,1,2", "IF(A1,1,2))", "(1,2)"].forEach((text) => assert.equal(argumentStarts(text), null, text));
  });
});
