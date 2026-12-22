// GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: worked examples and refusals. Reference values are in
// test_concentrationReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { expectAll, formulaValue, spilledBeside, valuesOn } from "./formulaAnswers.ts";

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

  it("keep a weighted mass whose products are far from the values and weights alone", () => {
    assert.ok(Math.abs(Number(formulaValue("=GINI({1E-200,2E-200,1E200}, {1,1,0})")) - 1 / 6) < 1e-15);
    assert.ok(Math.abs(Number(formulaValue("=GINI({1E-200,1E200}, {1E200,1E-200})")) - 0.5) < 1e-15);
    assert.equal(formulaValue("=GINI({1E308,1E308})"), 0);
    assert.equal(formulaValue("=GINI({1,2}, {1E308,1E308})"), formulaValue("=GINI({1,2})"));
    assert.deepEqual(spilledBeside("=LORENZ({1E308,1E308})", [[0]])[1]?.slice(0, 2), [0.5, 0.5]);
  });

  it("take Theil's L of values whose ratios leave the doubles, and refuse a zero there", () => {
    const near = (formula: string, expected: number): void => assert.ok(Math.abs(Number(formulaValue(formula)) / expected - 1) < 1e-14, formula);
    near("=THEIL.INDEX({1E-200,1E200}, 1)", 200 * Math.LN10 - Math.LN2);
    near("=THEIL.INDEX({1E-155,1E155}, 1)", 155 * Math.LN10 - Math.LN2);
    assert.equal(formulaValue("=THEIL.INDEX({0,1E200}, 1)"), "#NUM!");
  });

  it("keep exact cut ties at any scale, and HHI a total in the smallest doubles", () => {
    const classes = (formula: string): CellValue[] => spilledBeside(formula, [[0]])[0]?.slice(0, 20) ?? [];
    const expected = [...Array.from({ length: 16 }, () => "A"), "B", "B", "B", "C"];
    assert.deepEqual(classes("=ABC.CLASS(SEQUENCE(1, 20, 0.7, 0))"), expected);
    assert.deepEqual(classes("=ABC.CLASS(SEQUENCE(1, 20, 7, 0))"), expected);
    assert.deepEqual(classes("=ABC.CLASS({8.0001,1.9999})").slice(0, 2), ["B", "C"]);
    assert.deepEqual(classes("=ABC.CLASS({1E292,1E292,1E292,1E292,1.7976931348623153E308})").slice(0, 5), ["C", "C", "C", "C", "C"]);
    assert.deepEqual(classes("=ABC.CLASS({1.7976931348623153E308,1E292,1E292,1E292,1E292})").slice(0, 5), ["C", "C", "C", "C", "C"]);
    assert.equal(formulaValue("=HHI({1E-162,1E-162,1E-162,1E-162,1E-162})"), Number.MIN_VALUE);
  });
});

describe("concentration measures' arguments", () => {
  it("answer a reference past the sheet without laying it out", () => {
    const sheets = [
      { name: "S", data: [[{ v: 1 }]] },
      { name: "E", data: [[{ v: 1 }, { v: "=NA()" }]] },
    ];
    const formulas = [
      "=GINI(S!A1:XFD262144)",
      "=GINI({1,2}, S!A1:XFD262144)",
      "=ABC.CLASS({1,2}, S!A1:XFD262144)",
      "=ABC.CLASS({1,2}, E!A1:XFD262144)",
      "=ROWS(RLE(S!A1:XFD262144))",
      "=INDEX(RLE(S!A1:XFD262144), 2, 2)",
      "=RLE(E!A1:XFD262144)",
    ];
    assert.deepEqual(valuesOn(sheets, formulas), ["#VALUE!", "#VALUE!", "#NUM!", "#N/A", 2, 2 ** 32 - 1, "#N/A"]);
  });

  it("read their arguments in order before refusing a value", () => {
    expectAll([
      ["=GINI(NA(), 1/0)", "#N/A"],
      ["=GINI({1,2}, 1/0)", "#DIV/0!"],
      ["=THEIL.INDEX(NA(), 1/0)", "#N/A"],
      ["=THEIL.INDEX(1/0, NA())", "#DIV/0!"],
      ["=GINI({1,-1}, NA())", "#N/A"],
      ["=THEIL.INDEX({-1,2}, NA())", "#N/A"],
      ['=ABC.CLASS({0,0}, "x")', "#VALUE!"],
    ]);
  });
});
