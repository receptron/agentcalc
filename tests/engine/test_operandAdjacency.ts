// Two operands with no operator between them (`"a" "b"`, `"a"B1`, `TRUE"a"`) make a formula Excel cannot
// read, where a space between two references is their intersection (`A1:B2 B1:C3`, `$E1 6:3`, `#REF! B1`).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { operandsApart, solidPairs } from "../../src/engine/operandAdjacency.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";

const apart = (body: string): boolean => operandsApart(formulaTokens(body, SPREADSHEET_ERRORS));

const TOGETHER = [
  '"a" "b"',
  '"a""b"x',
  '"a"B1',
  'B1"a"',
  '"a"1',
  '1"a"',
  'TRUE"a"',
  '#N/A"a"',
  '{1}"a"',
  'B1%"a"',
  '"a"(1)',
  "1 2",
  "B1 1",
  "1 B1",
  "1.5.5",
  "{1} {2}",
  '"a" & "b" "c"',
  "SUM(1 2)",
  '1% "a"',
  'T[]"x"',
  '"x"[]',
  "1[]",
  "T[] 1",
];
const APART = [
  "A1 B1",
  "A1:B2 B1:C3",
  "$E$1:$D$3 6:3",
  "6:3 A1",
  "A:A 2:2",
  "(A1) (B1)",
  "A1# B1",
  "'My Sheet'!A1 B1",
  "SUM(A1:B2 B1:C3)",
  "SUM(1,2)",
  "SUM (1,2)",
  "LAMBDA(x,x*2)(3)",
  "1FOO",
  "2.50a",
  "1%",
  "A1#",
  '"a""b"',
  '"a"&"b"',
  "#REF! B1",
  "SUM(#VALUE! B2)",
  "T[]",
  "T[] B1",
  "B1 T[]",
  "[]Sheet1!A1",
  "A1 []Sheet1!A1",
  "T[]#",
  "T[]*2",
  "[] B1",
  "-1",
  "",
  "   ",
];

describe("operandsApart", () => {
  it("refuses text, a number, an error or an array constant standing beside another operand", () => {
    TOGETHER.forEach((body) => assert.equal(apart(body), false, body));
  });
  it("accepts references meeting at a space, calls, operators, and a name after a number", () => {
    APART.forEach((body) => assert.equal(apart(body), true, body));
  });
});

describe("solidPairs", () => {
  it("pairs each token outside whitespace with the one before it, noting a space between", () => {
    assert.deepEqual(
      solidPairs(formulaTokens("A1 +B1")).map(({ previous, token, spaced }) => [previous.text, token.text, spaced]),
      [
        ["A1", "+", true],
        ["+", "B1", false],
      ],
    );
  });
  it("marks a row number touching a range operator as part of a range", () => {
    const pairs = solidPairs(formulaTokens("A1 6:3"));
    assert.deepEqual(
      pairs.map(({ previousInRange, tokenInRange }) => [previousInRange, tokenInRange]),
      [
        [false, true],
        [true, false],
        [false, true],
      ],
    );
  });
  it("has no pair for no token or one", () => {
    assert.deepEqual(solidPairs([]), []);
    assert.deepEqual(solidPairs(formulaTokens(" A1 ")), []);
  });
});
