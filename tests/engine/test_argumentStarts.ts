import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { argumentStarts, wholeCallIn } from "../../src/engine/argumentStarts.ts";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";

describe("argumentStarts", () => {
  it("finds where each argument of one call starts, past its spaces", () => {
    const cases: readonly (readonly [string, number[]])[] = [
      ["IF(A1,1,2)", [3, 6, 8]],
      ["IF( A1 ,  1,2)", [4, 10, 12]],
      ["F()", []],
      ["IF(,,)", [3, 4, 5]],
      ["IFS(SUM(1,2)>0,{1,2},TRUE,3)", [4, 15, 21, 26]],
      ['IF(A1=",",B1,C1)', [3, 10, 13]],
      ["CHOOSE(INDEX(A1:B2,1,[1]),1,2)", [7, 26, 28]],
      ["IF(A1 , , 2 )", [3, 7, 10]],
      ["SWITCH((1,2),1,2)", [7, 13, 15]],
      ["IFS(FALSE,[1,0,2],A1,1)", [4, 10, 13, 15, 18, 21]],
      ['IF(A1="a\\",B1,C1)', [3]],
    ];
    cases.forEach(([call, starts]) => assert.deepEqual(argumentStarts(call), starts, call));
  });

  it("places every argument parseFunctionArgs splits, over generated calls", () => {
    const PIECES = ["A1", " ", ",", "(", ")", "{1,2}", "[", "]", '","', '"a\\"', "'x'", "SUM(1,2)", "<0.2", "+"];
    const GENERATED_CALLS = 2000;
    const LONGEST_BODY = 12;
    const seed = { value: 1 };
    const next = (bound: number): number => ((seed.value = (seed.value * 48271) % 2147483647), seed.value % bound);
    Array.from({ length: GENERATED_CALLS }, () => `IF(${Array.from({ length: next(LONGEST_BODY) }, () => PIECES[next(PIECES.length)]).join("")})`).forEach(
      (call) => {
        const starts = argumentStarts(call);
        if (starts === null) return;
        const args = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1));
        assert.equal(starts.length, args.length, call);
        args.forEach((arg, index) => assert.equal(call.slice(starts[index], (starts[index] ?? 0) + arg.length), arg, call));
      },
    );
  });

  it("answers null for text that is not one call and nothing after it", () => {
    ["", "A1", "(IF(A1,1,2))", "IF(A1,1,2)+1", "IF(A1,1,2", "IF(A1,1,2))", "(1,2)"].forEach((text) => assert.equal(argumentStarts(text), null, text));
  });
});

describe("wholeCallIn", () => {
  it("finds a deciding argument's whole call, bare or in brackets, and where it starts", () => {
    assert.deepEqual(wholeCallIn("SEQUENCE(2)"), { offset: 0, call: "SEQUENCE(2)" });
    assert.deepEqual(wholeCallIn("(SEQUENCE(2))"), { offset: 1, call: "SEQUENCE(2)" });
    assert.deepEqual(wholeCallIn("( ( SEQUENCE(2) ) )"), { offset: 4, call: "SEQUENCE(2)" });
  });

  it("answers null for anything that is not one call", () => {
    ["", "A1", "(A1)", "SEQUENCE(2)+1", "(SEQUENCE(2))+1", "(SEQUENCE(2)+1)", "(1,2)", "{1,2}"].forEach((text) => assert.equal(wholeCallIn(text), null, text));
  });
});
