// callInBrackets (bracketedCall.ts): a formula that is one call in brackets is that call; anything else is not.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { callInBrackets } from "../../src/engine/bracketedCall.ts";

describe("callInBrackets", () => {
  const calls: [string, string][] = [
    ["(SUM(A1))", "SUM(A1)"],
    ["((SORT(A1:A3)))", "SORT(A1:A3)"],
    ["( INDEX(A1:A3,{2}) )", "INDEX(A1:A3,{2})"],
    ['(LEN(")"))', 'LEN(")")'],
    ["(LET.VALUE(3))", "LET.VALUE(3)"],
    ["(index(a1:a3,2))", "index(a1:a3,2)"],
    ["(IF(A1,(B1),C1))", "IF(A1,(B1),C1)"],
  ];
  calls.forEach(([formula, call]) => {
    it(`${formula} is ${call}`, () => assert.equal(callInBrackets(formula), call));
  });

  const others = [
    "SUM(A1)",
    "(A1)",
    "((A1:A3))",
    "(A1,B1)",
    "(SUM(A1)+1)",
    "(SUM(A1))+(SUM(B1))",
    "(SUM(A1)+SUM(B1))",
    "(SUM(A1)",
    "SUM(A1))",
    "()",
    "",
    "   ",
    '("(a)")',
    "(1)",
    "(-SUM(A1))",
    "(SUM(A1)(2))",
    "(SUM)",
  ];
  others.forEach((formula) => {
    it(`${JSON.stringify(formula)} is no call in brackets`, () => assert.equal(callInBrackets(formula), null));
  });
});
