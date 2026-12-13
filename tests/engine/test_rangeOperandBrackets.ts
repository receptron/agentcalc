// A bracketed reference beside the range operator: Excel reads `(A1):B2` and `A1:(B2)` as `A1:B2`, and
// `(A1:B2):C3` as the smallest range holding both. Rerun the generated part with RANGE_BRACKETS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCodeOf } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { withRangeOperandBracketsDropped } from "../../src/engine/rangeOperandBrackets.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { generatedBracketedRange } from "./rangeOperandBracketsGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["RANGE_BRACKETS_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 200;
const GRID_ROWS = 4;
const GRID_COLUMNS = 3;
const ROW_STEP = 10;

describe("withRangeOperandBracketsDropped: brackets dropped", () => {
  const dropped: readonly (readonly [string, string])[] = [
    ["(A1):B2", "A1:B2"],
    ["A1:(B2)", "A1:B2"],
    ["(A1):(B2)", "A1:B2"],
    ["SUM((A1):B2)", "SUM(A1:B2)"],
    ["SUM((A1:B2):C3)", "SUM(A1:B2:C3)"],
    ["SUM(A1:(B2):C3)", "SUM(A1:B2:C3)"],
    ["((A1)):B2", "A1:B2"],
    ["(( A1 )):( (B2) )", "A1:B2"],
    ["($A$1):B$2", "$A$1:B$2"],
    ["(A:A):C", "A:A:C"],
    ["(1:3):5", "1:3:5"],
    ["-(A1):B2", "-A1:B2"],
    ["1+(A1):B2*2", "1+A1:B2*2"],
    ["(A1):INDEX(A1:C3,2,2)", "A1:INDEX(A1:C3,2,2)"],
    ["IF(TRUE,A1):(B2)", "IF(TRUE,A1):B2"],
    ['"x"&ROWS((A1):B2)', '"x"&ROWS(A1:B2)'],
    ["(A1+0):(B2)", "(A1+0):B2"],
    ["(5):(B2)", "(5):B2"],
    ["(A1):(5)", "A1:(5)"],
    ["(A1):B2:(C3*2)", "A1:B2:(C3*2)"],
    ["(IF(TRUE,A1:B2)):C3", "IF(TRUE,A1:B2):C3"],
    ["A1:((INDEX(A1:B2,0,0)))", "A1:INDEX(A1:B2,0,0)"],
    ["(SUM(A1)):B2", "SUM(A1):B2"],
    ["(IF(TRUE,A1)):Sheet2!B2", "IF(TRUE,A1):Sheet2!B2"],
  ];
  dropped.forEach(([body, expected]) => {
    it(`${body} reads ${expected}`, () => assert.equal(withRangeOperandBracketsDropped(body), expected));
  });
});

describe("withRangeOperandBracketsDropped: brackets kept", () => {
  const kept: readonly string[] = [
    "",
    "A1:B2",
    "(A1)",
    "SUM((A1))",
    "(A1)+B2",
    "(A1)+B2:C3",
    "SUM((A1),B2:C3)",
    "SUM(A1):B2",
    "IF(TRUE,A1):B2",
    "(A1+0):B2",
    "(x):B2",
    "(A1,B2):C3",
    "(Sheet2!A1):B2",
    "(A1):Sheet2!B2",
    "Sheet2!A1:(B2)",
    "(A1):B2:Sheet2!C3",
    "('My Sheet'!A1):B2",
    '"(A1):B2"',
    "(A1:B2",
    "A1):B2",
    "(A1)B2",
    "(A1) B2",
    "A1:(B2+1)",
    "(IF(TRUE,A1)+1):B2",
  ];
  kept.forEach((body) => {
    it(`${JSON.stringify(body)} is left as written`, () => assert.equal(withRangeOperandBracketsDropped(body), body));
  });
});

/** What `formula` (a body, no `=`) answers below a grid of numbers in A1:C4, errors by their code. */
function answerOf(formula: string): unknown {
  const rows = Array.from({ length: GRID_ROWS }, (_, row) => Array.from({ length: GRID_COLUMNS }, (_cell, col) => row * ROW_STEP + col + 1));
  const value = valueBelow(rows, `=${formula}`);
  return errorCodeOf(value) ?? value;
}

describe("the engine: a bracketed reference beside the range operator", () => {
  const answers: readonly (readonly [string, unknown])[] = [
    ["SUM((A1):B2)", 26],
    ["SUM(A1:(B2))", 26],
    ["SUM((A1):(B2))", 26],
    ["SUM(((A1)):B2)", 26],
    ["SUM((A1:B2):C3)", 108],
    ["SUM(A1:(B2):C3)", 108],
    ["ROWS((A1):B2)", 2],
    ["COLUMNS(A1:(C1))", 3],
    ["COUNTA((A1):(C4))", 12],
    ["SUM((A1):IF(TRUE,B2))", 26],
    ["(A1):B2", 1],
    ["SUM((A1):(5))", "#VALUE!"],
    ["SUM((IF(TRUE,A1)):B2)", 26],
    ["SUM((SUM(A1)):B2)", "#VALUE!"],
  ];
  answers.forEach(([formula, expected]) => {
    it(`=${formula} reads its range`, () => assert.equal(answerOf(formula), expected));
  });
});

describe(`rangeOperandBrackets: generated ranges (RANGE_BRACKETS_SEED=${SEED})`, () => {
  it("a range with bracketed reference ends answers as the range written without them", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => generatedBracketedRange(random)).forEach(({ formula, plain }) => {
      if (plain !== null) assert.deepEqual(answerOf(formula), answerOf(plain), `${formula} (RANGE_BRACKETS_SEED=${SEED})`);
    });
  });

  it("the reading leaves no bracket it would drop", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => generatedBracketedRange(random).formula).forEach((formula) => {
      const once = withRangeOperandBracketsDropped(formula);
      assert.equal(withRangeOperandBracketsDropped(once), once, `${formula} (RANGE_BRACKETS_SEED=${SEED})`);
    });
  });
});
