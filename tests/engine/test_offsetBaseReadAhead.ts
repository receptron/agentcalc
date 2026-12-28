import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mayCalculateOffsetBaseAhead } from "../../src/engine/offsetBaseReadAhead.ts";

const FUNCTIONS = new Set(["IF", "CHOOSE", "INDEX", "OFFSET", "LET", "RAND", "LHS", "SAMPLE", "SPARKLINE", "INDIRECT", "SUM", "TRUE", "FALSE", "LOG10"]);
const isFunctionName = (name: string): boolean => FUNCTIONS.has(name);

describe("mayCalculateOffsetBaseAhead", () => {
  it("permits choosing, logical and reference calls over cells, logicals, numbers and bound names", () => {
    [
      "IF(TRUE,A3)",
      "CHOOSE(1,A3)",
      "INDEX(A1:A4,IF(TRUE,2))",
      "OFFSET(IF(TRUE,A1),1,0)",
      "LET(x,B2,x)",
      "INDEX((A1:A2,A3:A4),1,1,IF(1<0.5,1,2))",
      "IF(A$1>0,$A2,A3)",
      "IF(LOG10>0,A1,A2)",
      "IFERROR(A1,A2)",
    ].forEach((text) => assert.equal(mayCalculateOffsetBaseAhead(text, isFunctionName), true, text));
  });

  it("refuses a draw, a sampler or chart handed or called, another call, a sheet, text, an array, arithmetic or a named CHOOSE index", () => {
    [
      "IF(RAND()>0.5,A1,A2)",
      "IF(SUM(REDUCE(1,A1,LHS))>0,A1,A2)",
      "IF(SUM(SAMPLE(A1:A2,1)),A1,A2)",
      'IF(SPARKLINE(A1:A2)="",A1,A2)',
      'INDIRECT("A1")',
      "IF(TRUE,Missing!A1)",
      "IF(TRUE,'My S'!A1)",
      "INDEX({1,2},1)",
      "IF(TRUE,A1+0)",
      "IF(TRUE,A1&A2)",
      "CHOOSE(B1,A1,A2)",
      "IF(TRUE,税率)",
      "IF(TRUE,LHS)",
    ].forEach((text) => assert.equal(mayCalculateOffsetBaseAhead(text, isFunctionName), false, text));
  });
});
