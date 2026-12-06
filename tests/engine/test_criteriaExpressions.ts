// A criteria argument is an expression like any other: a literal (">=2"), a
// cell (C1) or a concatenation (">="&C1). It used to be read as source text, so
// C1 was matched against the letters "C1" and the function answered a silent 0.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";

// A = numbers, B = labels, C1 = a threshold, formula in D1.
const evaluate = (formula: string): unknown => {
  const sheet: SheetData = {
    name: "S",
    data: [
      [{ v: 1 }, { v: "x" }, { v: 2 }, { v: formula }],
      [{ v: 2 }, { v: "y" }],
      [{ v: 3 }, { v: "x" }],
    ],
  };
  return cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 3);
};

describe("criteria held in a cell", () => {
  it("matches the cell's number", () => {
    assert.equal(evaluate("=COUNTIF(A1:A3,C1)"), 1);
  });

  it("matches the cell's text", () => {
    assert.equal(evaluate("=COUNTIF(B1:B3,B1)"), 2);
    assert.equal(evaluate("=SUMIF(B1:B3,B1,A1:A3)"), 4);
    assert.equal(evaluate("=AVERAGEIF(B1:B3,B1,A1:A3)"), 2);
    assert.equal(evaluate("=SUMIFS(A1:A3,B1:B3,B3)"), 4);
  });
});

describe("criteria built with &", () => {
  it("compares against the concatenated threshold", () => {
    assert.equal(evaluate('=COUNTIF(A1:A3,">="&C1)'), 2);
    assert.equal(evaluate('=SUMIF(A1:A3,">="&C1)'), 5);
    assert.equal(evaluate('=COUNTIFS(A1:A3,">="&C1,B1:B3,"x")'), 1);
    assert.equal(evaluate('=AVERAGEIFS(A1:A3,A1:A3,"<"&C1)'), 1);
  });
});

describe("criteria written as a literal still work", () => {
  it("comparisons, text and wildcards", () => {
    assert.equal(evaluate('=COUNTIF(A1:A3,">=2")'), 2);
    assert.equal(evaluate('=COUNTIF(B1:B3,"x")'), 2);
    assert.equal(evaluate('=COUNTIF(B1:B3,"X")'), 2);
    assert.equal(evaluate('=COUNTIF(B1:B3,"<>x")'), 1);
    assert.equal(evaluate('=COUNTIF(B1:B3,"?")'), 3);
    assert.equal(evaluate('=COUNTIFS(A1:A3,">1",A1:A3,"<3")'), 1);
  });
});

const countIn = (range: string, criteria: string): unknown => {
  const sheet: SheetData = { name: "S", data: [[{ v: "2020-01-01" }, { v: `=COUNTIF(${range},${criteria})` }], [{ v: 1 }], [{ v: "2020-01-02" }]] };
  return cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 1);
};

// A date written as a literal is a date, as in Excel. Read as source text it was
// parseFloat'ed to 1 and matched the NUMBER 1 instead of the date.
describe("criteria written as a date", () => {
  it("matches the date, not the number its first digits spell", () => {
    assert.equal(countIn("A1", '"2020/1/1"'), 1);
    assert.equal(countIn("A2", '"2020/1/1"'), 0);
    assert.equal(countIn("A1:A3", '"2020-01-01"'), 1);
  });
});

describe("a criteria that evaluates to an error", () => {
  it("matches the cells holding that error, as Excel does, rather than answering it", () => {
    assert.equal(evaluate("=COUNTIF(A1:A3,1/0)"), 0);
    assert.equal(evaluate("=SUMIF(A1:A3,1/0)"), 0);
    assert.equal(evaluate("=COUNTIFS(A1:A3,1/0)"), 0);
    assert.equal(evaluate("=SUMIFS(A1:A3,A1:A3,1/0)"), 0);
    assert.equal(evaluate('=COUNTIF(A1:A3,"<>"&(1/0))'), 0);
  });

  it("leaves AVERAGEIF and AVERAGEIFS with nothing to average", () => {
    assert.equal(evaluate("=AVERAGEIF(A1:A3,1/0)"), "#DIV/0!");
    assert.equal(evaluate("=AVERAGEIFS(A1:A3,A1:A3,1/0)"), "#DIV/0!");
  });
});
