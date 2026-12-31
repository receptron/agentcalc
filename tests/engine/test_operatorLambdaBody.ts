// Which LAMBDA bodies are a calculation of value operators alone over literals and the LAMBDA's own parameters.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOperatorBody } from "../../src/engine/operatorLambdaBody.ts";

const PERMITTED: readonly (readonly [string, readonly string[]])[] = [
  ["rc*2", ["rc"]],
  ["-rc", ["rc"]],
  ["(-rc)", ["rc"]],
  ["rc%", ["rc"]],
  ["rc^-2", ["rc"]],
  ["rc*-+-2", ["rc"]],
  ['rc&"x"', ["rc"]],
  ['"a""b"&rc', ["rc"]],
  ["rc<=1", ["rc"]],
  ["rc<>1", ["rc"]],
  ["rc=rc", ["rc"]],
  ["rc+TRUE", ["rc"]],
  ["((rc))*(2)", ["rc"]],
  ["RC + 1", ["rc"]],
  ["x*rc", ["x", "rc"]],
  ["I1+1", ["I1"]],
  ["ı1*2", ["ı1"]],
  ["1+2", ["rc"]],
  ["(1)", ["rc"]],
  ["+1", ["rc"]],
  ["1", ["rc"]],
];

const REFUSED: readonly (readonly [string, readonly string[], string])[] = [
  ["rc", ["rc"], "the argument itself"],
  ["(rc)", ["rc"], "the argument itself, bracketed"],
  ["((rc))", ["rc"], "the argument itself, bracketed twice"],
  ["+rc", ["rc"], "a sign + keeps a reference"],
  ["rc rc", ["rc"], "a space between operands intersects"],
  ["rc< =1", ["rc"], "a comparison split by a space"],
  ["rc+", ["rc"], "an operator without its operand"],
  ["(rc+1", ["rc"], "an open bracket"],
  ["rc)+1", ["rc"], "a stray bracket"],
  ["()", ["rc"], "an empty bracket"],
  ["", ["rc"], "an empty body"],
  ["   ", ["rc"], "a body of spaces"],
  ["A1+1", ["rc"], "a cell"],
  ["rc+A1:B2", ["rc"], "a range"],
  ["(A1,B1)", ["rc"], "a union"],
  ["Missing!A1+rc", ["rc"], "a sheet"],
  ["SUM(rc)", ["rc"], "a call"],
  ["rc(1)", ["rc"], "a parameter called"],
  ["RAND()*rc", ["rc"], "a draw"],
  ["{1,2}*rc", ["rc"], "an array"],
  ["#N/A+rc", ["rc"], "an error literal"],
  ["y+1", ["rc"], "another name"],
  ['"a\\"b"&rc', ["rc"], "a backslash"],
  ['"open&rc', ["rc"], "an unclosed text"],
  ["'s'!A1+rc", ["rc"], "a quoted sheet"],
  ["rc@", ["rc"], "an operator outside the value operators"],
];

describe("isOperatorBody", () => {
  it("permits a calculation of value operators over literals and the parameters", () => {
    PERMITTED.forEach(([body, parameters]) => assert.equal(isOperatorBody(body, parameters), true, body));
  });

  it("refuses everything else", () => {
    REFUSED.forEach(([body, parameters, why]) => assert.equal(isOperatorBody(body, parameters), false, `${body}: ${why}`));
  });
});
