import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countIfCallOverArray, isDrawnScalarChoice } from "../../src/engine/arrayCountIfRange.ts";
import type { LiftedCall } from "../../src/engine/arrayMatchType.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

describe("isDrawnScalarChoice", () => {
  it("accepts a whole IF that draws, deciding on a written logical or one comparison, between scalar calculations", () => {
    [
      "IF(RAND()<0.4,1/0,1)",
      "IF(TRUE,1/0,RAND())",
      "if(false,NA(),rand())",
      " ( IF((RAND()>=0.5),NA(),-RAND()*2) ) ",
      "IF(RAND()<>RAND(),#N/A,2%)",
      "IF(1=RAND(),1E-3,(1+2)^2)",
    ].forEach((text) => assert.equal(isDrawnScalarChoice(text), true, text));
  });

  it("refuses anything that may read a cell, answer a table, draw otherwise or not at all, or is no whole IF", () => {
    [
      "IF(TRUE,1/0,0.25)",
      "IF(RAND()<0.4,A1,1)",
      "IF(RAND()<0.4,S!A1,1)",
      "IF(RAND()<0.4,{1;2},1)",
      "IF(RAND()<0.4,1)",
      "IF(RAND()<0.4,1,2,3)",
      "IF(RAND ()<0.4,1,2)",
      "IF(RAND()<0.4<1,1,2)",
      "IF(RANDBETWEEN(1,2)<2,1,2)",
      'IF(RAND()<0.4,"a",1)',
      "IF(RAND()<0.4,1,2)+1",
      "IF(x,RAND(),1)",
      "IF(RAND(),1,2)",
      "CHOOSE(1,RAND(),2)",
      "",
    ].forEach((text) => assert.equal(isDrawnScalarChoice(text), false, text));
  });
});

describe("countIfCallOverArray", () => {
  const call = (overrides: Partial<LiftedCall>, value: FormulaValue = DIV_ZERO_ERROR): LiftedCall => ({
    name: "COUNTIF",
    args: ["IF(RAND()<0.4,1/0,1)", "{1;2}"],
    liftsAt: (place) => place === 1,
    liftsBeyondHeldValuesAt: (place) => place === 1,
    evaluate: () => value,
    writableAsValue: () => true,
    onKnownSheets: () => true,
    isPublicBuiltIn: () => true,
    withinElements: false,
    ...overrides,
  });

  it("writes the range as what it answered", () => {
    assert.equal(countIfCallOverArray(call({})), "COUNTIF(#DIV/0!,{1;2})");
    assert.equal(countIfCallOverArray(call({}, 1)), "COUNTIF(1,{1;2})");
    assert.equal(countIfCallOverArray(call({}, true)), "COUNTIF(TRUE,{1;2})");
  });

  it("keeps the call as written otherwise", () => {
    [
      call({ withinElements: true }),
      call({ liftsAt: () => true }),
      call({ liftsAt: () => false }),
      call({ args: ["IF(RAND()<0.4,1/0,1)", "{1}"] }),
      call({ args: ["IF(RAND()<0.4,1/0,1)", "SORT({1;2})"] }),
      call({ args: ["IF(RAND()<0.4,1/0,1)", "{1;2}", "1"] }),
      call({ args: ["IF(RAND()<0.4,A1,1)", "{1;2}"] }),
    ].forEach((lifted) => assert.equal(countIfCallOverArray(lifted), null, lifted.args.join(",")));
    assert.equal(countIfCallOverArray(call({}, [[1]])), null);
  });
});
