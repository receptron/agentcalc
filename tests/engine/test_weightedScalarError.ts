// A weighted statistic's argument that answers one error, a call's included, answers that error rather than the
// shape check's #VALUE!, as CORREL's first error does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";

const ROWS = [
  [1, 2],
  [3, 4],
  [5, 6],
];

const FAILING_CALLS: readonly (readonly [string, string])[] = [
  ["SEQUENCE(0)", "#CALC!"],
  ["SEQUENCE(NA())", "#N/A"],
  ["SEQUENCE(1/0)", "#DIV/0!"],
  ["FILTER(A1:A3,A1:A3>9)", "#CALC!"],
  ["INDEX(B1:B3,NA())", "#N/A"],
  ["LET(x,NA(),x)", "#N/A"],
];

const answers = (formula: string, expected: unknown): void => assert.equal(valueBelow(ROWS, formula), expected, formula);

describe("a weighted statistic's argument that answers one error", () => {
  it("answers that error, in the values or in the weights", () => {
    FAILING_CALLS.forEach(([call, error]) => {
      answers(`=AVERAGE.WEIGHTED(${call},B1:B3)`, error);
      answers(`=AVERAGE.WEIGHTED(A1:A3,${call})`, error);
      answers(`=MEDIAN.WEIGHTED(${call},B1:B3)`, error);
      answers(`=STDEV.WEIGHTED(A1:A3,${call})`, error);
      answers(`=PERCENTILE.WEIGHTED(${call},B1:B3,0.5)`, error);
    });
  });

  it("answers that error in META.ANALYSIS's effects, variances and labels", () => {
    FAILING_CALLS.forEach(([call, error]) => {
      answers(`=META.ANALYSIS(${call},B1:B3)`, error);
      answers(`=META.ANALYSIS(A1:A3,${call})`, error);
      answers(`=META.ANALYSIS(A1:A3,B1:B3,"dl",${call})`, error);
    });
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl",NA())', "#N/A");
  });

  it("keeps the shape check for a table that is not one error", () => {
    answers("=AVERAGE.WEIGHTED(SEQUENCE(2),B1:B3)", "#VALUE!");
    answers("=AVERAGE.WEIGHTED(SEQUENCE(1),B1:B3)", "#VALUE!");
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl","x")', "#VALUE!");
    answers("=AVERAGE.WEIGHTED(SEQUENCE(3),B1:B3)", 28 / 12);
  });
});
