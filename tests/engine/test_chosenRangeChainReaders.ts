// Which readers read a chosen range chain as its range, and which arguments name a function answering anew
// (src/engine/chosenRangeChainReaders.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readsChosenRangeChains, writesDrawingName } from "../../src/engine/chosenRangeChainReaders.ts";

describe("readsChosenRangeChains", () => {
  it("permits the plain aggregates and AND, OR, XOR, in any case", () => {
    ["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "AND", "OR", "XOR", "sum", "Xor"].forEach((name) => assert.equal(readsChosenRangeChains(name), true, name));
  });

  it("refuses every other reader, a delegating or ordering one included", () => {
    ["SUBTOTAL", "AGGREGATE", "LARGE", "SMALL", "AVERAGEA", "MINA", "SUMIF", "COUNTIF", "COUNTA", "ABS", "PRODUCT", "", "SUM2", "_xlfn.SUM"].forEach((name) =>
      assert.equal(readsChosenRangeChains(name), false, name),
    );
  });
});

describe("writesDrawingName", () => {
  it("finds a drawing, sampling or clock name called, handed by name or bound", () => {
    [
      "IF(RAND()<0.5,A1:A3,1)",
      "IF(REDUCE(1,{100},RANDBETWEEN)<50,A1,1)",
      "IF(REDUCE(1,{1},LHS)>0.42,A1,1)",
      "IF(LET(x,LHS(1,1),LHS,1,SUM(x))>0.3,A1,1)",
      "IF(NOW()>0,A1,1)",
      "IF(today()>0,A1,1)",
      "CHOOSE(1,A1,RANDARRAY(2))",
      "IF(SAMPLE(A1:A3,1)>0,A1,1)",
      "IF(RANDOM.DRAW(1,2,3)>0,A1,1)",
    ].forEach((text) => assert.equal(writesDrawingName(text), true, text));
  });

  it("finds none in a text without one, or with one only inside a literal", () => {
    ["IF(TRUE,A1:IFERROR(A3,A3),1)", 'IF(A1="RAND",A1,1)', "IF(RANDOMIZE>0,A1,1)", "IF(SUMRAND(1),A1,1)", "", "LHS2"].forEach((text) =>
      assert.equal(writesDrawingName(text), false, text),
    );
  });
});
