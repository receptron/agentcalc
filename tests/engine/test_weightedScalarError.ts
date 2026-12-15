// A weighted statistic's argument that answers one error, a call's included, answers that error rather than the
// shape check's #VALUE!, as CORREL's first error does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";

const ROWS = [
  [1, 2, "=1/0", "=NA()"],
  [3, 4, "", ""],
  [5, 6, "", ""],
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
      answers(`=MEDIAN.WEIGHTED(A1:A3,${call})`, error);
      answers(`=STDEV.WEIGHTED(${call},B1:B3)`, error);
      answers(`=STDEV.WEIGHTED(A1:A3,${call})`, error);
      answers(`=PERCENTILE.WEIGHTED(${call},B1:B3,0.5)`, error);
      answers(`=PERCENTILE.WEIGHTED(A1:A3,${call},0.5)`, error);
    });
  });

  it("answers that error in META.ANALYSIS's effects, variances and labels", () => {
    FAILING_CALLS.forEach(([call, error]) => {
      answers(`=META.ANALYSIS(${call},B1:B3)`, error);
      answers(`=META.ANALYSIS(A1:A3,${call})`, error);
      answers(`=META.ANALYSIS(A1:A3,B1:B3,"dl",${call})`, error);
    });
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl",NA())', "#N/A");
    // The labels are read last: an error cell in the effects, or a method it does not know, answers first.
    answers('=META.ANALYSIS(C1:C3,B1:B3,"dl",NA())', "#DIV/0!");
    answers('=META.ANALYSIS(A1:A3,B1:B3,"bad",NA())', "#VALUE!");
  });

  it("answers an error cell in the values before the weights' failure, and a missing sheet before both", () => {
    ["AVERAGE.WEIGHTED", "MEDIAN.WEIGHTED", "STDEV.WEIGHTED"].forEach((name) => {
      answers(`=${name}(C1:C1,SEQUENCE(NA()))`, "#DIV/0!");
      answers(`=${name}(C1:C1,UNIQUE(1/0))`, "#DIV/0!");
      answers(`=${name}(D1:D1,UNIQUE(1/0))`, "#N/A");
      answers(`=${name}(UNIQUE(1/0),Missing!B1)`, "#REF!");
      answers(`=${name}(SEQUENCE(NA()),Missing!B1:B3)`, "#REF!");
      answers(`=${name}(NA(),Missing!B1)`, "#REF!");
    });
  });

  it("answers the first pair's error before a later pair's, and a missing sheet in any pair first", () => {
    answers("=AVERAGE.WEIGHTED(1,UNIQUE(1/0),UNIQUE(NA()+0),1)", "#DIV/0!");
    answers("=AVERAGE.WEIGHTED(UNIQUE(1/0),1,Missing!A1,1)", "#REF!");
    answers("=PERCENTILE.WEIGHTED(SEQUENCE(NA()),B1:B3,Missing!A1)", "#REF!");
    answers("=STDEV.WEIGHTED(SEQUENCE(NA()),B1:B3,Missing!A1)", "#REF!");
  });

  it("keeps a reference's one error cell for the shape check, where a call's one error answers", () => {
    answers("=AVERAGE.WEIGHTED(C1:C1,B1:B3)", "#VALUE!");
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl",C1:C1)', "#VALUE!");
    answers("=AVERAGE.WEIGHTED(MAKEARRAY(1,1,LAMBDA(r,c,NA())),B1:B3)", "#N/A");
    answers("=AVERAGE.WEIGHTED(MAKEARRAY(2,1,LAMBDA(r,c,NA())),B1:B3)", "#VALUE!");
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl",MAKEARRAY(2,1,LAMBDA(r,c,NA())))', "#VALUE!");
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl",MAKEARRAY(1,1,LAMBDA(r,c,NA())))', "#N/A");
  });

  it("keeps the shape check for a table that is not one error", () => {
    answers("=AVERAGE.WEIGHTED(SEQUENCE(2),B1:B3)", "#VALUE!");
    answers("=AVERAGE.WEIGHTED(SEQUENCE(1),B1:B3)", "#VALUE!");
    answers('=META.ANALYSIS(A1:A3,B1:B3,"dl","x")', "#VALUE!");
    answers("=AVERAGE.WEIGHTED(SEQUENCE(3),B1:B3)", 28 / 12);
  });
});
