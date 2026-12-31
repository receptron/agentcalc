// Which LAMBDA bodies are a calculation of value operators alone over literals.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isConstantCalculation } from "../../src/engine/operatorLambdaBody.ts";

// Long enough that reading the body once per piece would show as a slow test.
const LONG_BODY_TERMS = 20000;

const PERMITTED = [
  "1+2",
  "+1",
  "-1",
  "1 + 2",
  '"a"&"b"',
  '"a\\"b"&"c"',
  "TRUE=FALSE",
  "true<>false",
  "-+-1",
  "1*-+-2",
  "6/2",
  "2^-1",
  "1<2",
  "1>2",
  "1<=2",
  "1>=2",
  "1<>2",
  ".5+1.",
  "1.5E3*2",
  "1E+3",
];

const REFUSED: readonly (readonly [string, string])[] = [
  ["rc", "a parameter"],
  ["rc*2", "a parameter in a calculation"],
  ["-rc", "a parameter behind a sign"],
  ["x*rc", "parameters"],
  ["(1+2)", "a bracket"],
  ["1+(2)", "a bracket around an operand"],
  ["", "an empty body"],
  ["   ", "a body of spaces"],
  ["1 2", "a space between operands intersects"],
  ["1< =2", "a comparison split by a space"],
  ["1<>=2", "two comparisons side by side"],
  ["1<=>2", "two comparisons side by side, the other way"],
  ["1+", "an operator without its operand"],
  ["*1", "an operator before any operand"],
  ["2%", "a percent, written as a bracketed division"],
  ["-1%", "a percent behind a sign"],
  ["1%2", "a percent between operands"],
  ["A1+1", "a cell"],
  ["A1:B2", "a range"],
  ["Missing!A1", "a sheet"],
  ["'s'!A1", "a quoted sheet"],
  ["SUM(1)", "a call"],
  ["TRUE()", "a logical called"],
  ["1(2)", "a number called"],
  ["RAND()", "a draw"],
  ["{1,2}", "an array"],
  ["#N/A", "an error literal"],
  ["y+1", "a name"],
  ["1+\\1", "a backslash outside a text"],
  ['"open', "an unclosed text"],
  ['1&"', "a quote never closed"],
  ['1&"a\\"', "a text whose last quote is escaped"],
  ['"a""b"', "two texts side by side, as the evaluator reads doubled quotes"],
  ["1@", "an operator outside the value operators"],
  ["1,2", "a comma"],
];

describe("isConstantCalculation", () => {
  it("permits value operators over numbers, texts and logicals", () => {
    PERMITTED.forEach((body) => assert.equal(isConstantCalculation(body), true, body));
  });

  it("refuses every other body", () => {
    REFUSED.forEach(([body, why]) => assert.equal(isConstantCalculation(body), false, `${body}: ${why}`));
  });

  it("reads a long body in one pass", () => {
    assert.equal(isConstantCalculation(`${"1+".repeat(LONG_BODY_TERMS)}1`), true);
    assert.equal(isConstantCalculation(`${"-".repeat(LONG_BODY_TERMS)}1`), true);
    assert.equal(isConstantCalculation(`${"(".repeat(LONG_BODY_TERMS)}1${")".repeat(LONG_BODY_TERMS)}`), false);
    assert.equal(isConstantCalculation(`1&"${"a".repeat(LONG_BODY_TERMS)}`), false);
  });
});
