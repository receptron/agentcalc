// Which texts surely answer a table of more than one cell from the text alone: an expression of literals and
// arithmetic or comparison operators over one literal-sized RANDARRAY. Everything else is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDrawnTableExpression } from "../../src/engine/drawnTableExpression.ts";

describe("isDrawnTableExpression", () => {
  it("accepts operators, signs, brackets, numbers and error literals over one multi-cell RANDARRAY", () => {
    const accepted = [
      "RANDARRAY(1,2)",
      "RANDARRAY(2)",
      "randarray(1, 2) < 0.2",
      " RANDARRAY(1,2)<0.2 ",
      "1/(RANDARRAY(1,2)<0.2)",
      "RANDARRAY(1,2)<#N/A",
      "-RANDARRAY(2,2)*2>=-1",
      "(RANDARRAY(1,3)<0.5)+1",
      "RANDARRAY(1,2)^2<>1",
      "--((RANDARRAY(3,1)))",
      "0.5<=RANDARRAY(1,2)",
    ];
    accepted.forEach((text) => assert.equal(isDrawnTableExpression(text), true, text));
  });

  it("refuses a one-cell or invalid size, omitted or calculated sizes, and RANDARRAY's other arguments", () => {
    const sizes = ["RANDARRAY(1,1)", "RANDARRAY(1)", "RANDARRAY()", "RANDARRAY(0,2)", "RANDARRAY(1,0)", "RANDARRAY(1.5,2)", "RANDARRAY(-1,2)"];
    const written = ["RANDARRAY(1,A1)", "RANDARRAY(1,2,0,1)", "RANDARRAY(,2)", "RANDARRAY(1,)", "RANDARRAY(1,1+1)", "RANDARRAY(2000000,1)"];
    [...sizes, ...written].forEach((text) => assert.equal(isDrawnTableExpression(text), false, text));
  });

  it("refuses other calls, names, references, text, logicals, two drawing calls and malformed text", () => {
    const refused = [
      "INDEX(RANDARRAY(1,2),1,1)<0.5",
      "SEQUENCE(1,2)<0.5",
      "RANDARRAY(1,2)<A1",
      "RANDARRAY(1,2)<x",
      'RANDARRAY(1,2)&"a"',
      "RANDARRAY(1,2)<TRUE",
      "RANDARRAY(1,2)<RANDARRAY(1,2)",
      "RANDARRAY(1,2)<0.5%",
      "RANDARRAY(1,2)< =0.5",
      "RANDARRAY (2)",
      "RANDARRAY\t(1,2)<0.5",
      "RANDARRAY\n(1,2)<0.5",
      "RANDARRAY(1,2) 0.5",
      "RANDARRAY(1,2)<",
      "(RANDARRAY(1,2)",
      "(RANDARRAY(1,2),1)",
      "RANDARRAY(1,2)<1E3",
      "RANDARRAY(1,2)<1234567890123456789",
      "",
      "{1,2}<RANDARRAY(1,2)",
    ];
    refused.forEach((text) => assert.equal(isDrawnTableExpression(text), false, text));
  });

  it("refuses brackets nested past its depth without overflowing", () => {
    const deep = (depth: number): string => `${"(".repeat(depth)}RANDARRAY(1,2)${")".repeat(depth)}`;
    assert.equal(isDrawnTableExpression(deep(8)), true);
    assert.equal(isDrawnTableExpression(deep(100_000)), false);
  });
});
