// GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: worked examples and refusals. Reference values are in
// test_concentrationReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, formulaValue, spilledBeside } from "./formulaAnswers.ts";

describe("concentration measures", () => {
  it("answer the textbook extremes", () => {
    expectAll([
      ["=GINI({5,5,5,5})", 0],
      ["=GINI({0,0,0,8})", 0.75],
      ["=GINI(7)", 0],
      ["=HHI(100)", 10000],
      ["=HHI({0.5,0.5})", 0.5],
      ["=THEIL.INDEX({4,4,4})", 0],
      ["=THEIL.INDEX({4,4,4}, 1)", 0],
    ]);
  });

  it("count a value twice as a weight of 2", () => {
    assert.equal(formulaValue("=GINI({1,2,6}, {1,2,1})"), formulaValue("=GINI({1,2,2,6})"));
  });

  it("refuse negative values and weights, a zero total and a mismatched weight count", () => {
    expectAll([
      ["=GINI({1,-1,3})", "#NUM!"],
      ["=GINI({1,2}, {1,-1})", "#NUM!"],
      ["=GINI({0,0})", "#DIV/0!"],
      ["=GINI({1,2}, {0,0})", "#DIV/0!"],
      ["=GINI({1,2}, {1,2,3})", "#VALUE!"],
      ['=GINI({1,"a"})', "#VALUE!"],
      ["=GINI({1,#N/A})", "#N/A"],
      ["=HHI({10,-5})", "#NUM!"],
      ["=THEIL.INDEX({0,2}, 1)", "#NUM!"],
      ["=THEIL.INDEX({1,2}, 2)", "#NUM!"],
      ["=LORENZ({0,0})", "#DIV/0!"],
      ["=ABC.CLASS({1,2}, {0.9,0.8})", "#NUM!"],
      ["=ABC.CLASS({1,2}, {0,0.8})", "#NUM!"],
      ["=ABC.CLASS({1,2}, 1.5)", "#NUM!"],
      ["=RLE({1,#DIV/0!})", "#DIV/0!"],
    ]);
  });

  it("class a value by the share up to and including it, and keep the series' direction", () => {
    assert.deepEqual(spilledBeside("=ABC.CLASS(A1:C1)", [[5, 80, 15]])[0]?.slice(0, 3), ["C", "A", "B"]);
    assert.deepEqual(
      spilledBeside("=ABC.CLASS({10;10;80}, 0.5)", [[0]]).map((row) => row[0]),
      ["B", "B", "B"],
    );
  });

  it("finds runs across a column, text without regard to case", () => {
    assert.deepEqual(spilledBeside('=RLE({"x";"X";2;2;"x"})', [[0]]), [
      ["x", 2],
      [2, 2],
      ["x", 1],
    ]);
  });
});

describe("concentration measures at either end of the doubles", () => {
  it("answer as at ordinary scale, every measure but HHI being unchanged by scaling", () => {
    ["GINI({1,2,6})", "GINI({1,2,6}, {1,3,2})", "THEIL.INDEX({1,2,6})", "THEIL.INDEX({1,2,6}, 1)"].forEach((call) => {
      const plain = Number(formulaValue(`=${call}`));
      [1e300, 1e-300].forEach((scale) => {
        const scaled = Number(formulaValue(`=${call.replace("{1,2,6}", `{1,2,6}*${scale}`)}`));
        assert.ok(Math.abs(scaled - plain) <= 1e-15, `${call} at ${scale}: ${scaled}`);
      });
    });
    assert.deepEqual(spilledBeside("=ABC.CLASS({5,6,7}*2.5E307)", [[0]])[0]?.slice(0, 3), ["C", "A", "A"]);
    assert.equal(formulaValue("=HHI({1E200,1})"), "#NUM!");
  });

  it("read their arguments in order before refusing a value", () => {
    expectAll([
      ["=GINI({1,-1}, NA())", "#N/A"],
      ["=THEIL.INDEX({-1,2}, NA())", "#N/A"],
      ['=ABC.CLASS({0,0}, "x")', "#VALUE!"],
    ]);
  });
});
