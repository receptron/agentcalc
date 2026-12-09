// A value beside the range operator: Excel's `:` takes a reference on each side and answers #VALUE! for
// anything else, where a value used to be joined as text (`A1:IF(TRUE,5)` read `1:5` as a time). Rerun the
// generated part with RANGE_OPERAND_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCodeOf } from "../../src/engine/index.ts";
import { calculateSheet } from "../../src/engine/calculator.ts";
import "../../src/engine/functions/index.ts";
import { besideRangeOperator, decidedRange } from "../../src/engine/rangeOperandValues.ts";
import { generatedRange, type GeneratedRange } from "./rangeOperandGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["RANGE_OPERAND_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 300;
const GRID_ROWS = 4;
const GRID_COLUMNS = 3;
const FORMULA_ROW = 5;
const FORMULA_COLUMN = 5;
const ROW_STEP = 10;

const decidedAt = (expr: string, before?: number): string | undefined => {
  const decided = decidedRange(expr, before);
  return decided === undefined ? undefined : `${decided.kind}@${decided.rangeStart}`;
};

describe("decidedRange: a range decided by a value or an error", () => {
  const found: readonly (readonly [string, string])[] = [
    ["A1:5", "literal@0"],
    ["A1 : 5", "literal@0"],
    ['A1:"x"', "literal@0"],
    ["A1:true", "literal@0"],
    ["A1:TRUE", "literal@0"],
    ["A1:2.5", "literal@0"],
    ["A1:-1", "literal@0"],
    ["A1:(5)", "literal@0"],
    ["A1:(1+2)", "calculation@0"],
    ["A1:(B2+1)", "calculation@0"],
    ["(A1+0):B2", "calculation@0"],
    ["A1:-B2", "calculation@0"],
    ["5:A1", "literal@0"],
    ['"x":A1', "literal@0"],
    ["(5):A1", "literal@0"],
    ["false:Sheet2!B2", "literal@0"],
    ["1.5:2", "literal@0"],
    ["(5):(5)", "literal@0"],
    ["5:(5)", "literal@0"],
    ["A1:{1,2}", "literal@0"],
    ["A1:#N/A", "error@0"],
    ["C3:B3:(5)", "literal@0"],
    ["C3:B3:5", "literal@0"],
    ["(A1:5):B2", "literal@1"],
    ["SUM(B1,A1:5)+1:A1", "literal@13"],
    ["1+A1:5", "literal@2"],
    ["1+Sheet2!A1:5", "literal@2"],
    ['1+"a:b":A1', "literal@2"],
    ["1+(2+3):A1", "calculation@2"],
    ["1+12.5:A1", "literal@2"],
  ];
  found.forEach(([expr, decided]) => it(`${expr} is decided: ${decided}`, () => assert.equal(decidedAt(expr), decided)));
});

describe("decidedRange: ranges it leaves", () => {
  const kept: readonly string[] = [
    "",
    "A1:B2",
    "Sheet2!A1:B2",
    "'My Sheet'!A1:B2",
    "A1 : B2",
    "1:3",
    "$1:$3",
    "A:C",
    "A1:(B2)",
    "(A1):B2",
    "A1:B",
    "A1:x",
    "x:5",
    "A1:truex",
    '"1:5"',
    '"A1:5"&A1',
    'A1&":5"',
    "5",
    "A1:",
    ":5",
    "A1:(x)",
    "A1:(B2:C3)",
    "SUM(A1:5)",
    "IF(FALSE,A1:5,1)",
    "IF(TRUE,5):B2",
    "Sheet1:Sheet2!A1",
    "(A1,B1):C3",
  ];
  kept.forEach((expr) => it(`${JSON.stringify(expr)} has none`, () => assert.equal(decidedAt(expr), undefined)));
});

describe("decidedRange: before a call about to be evaluated", () => {
  const cases: readonly (readonly [string, number, string | undefined])[] = [
    ["5:IF(TRUE,1/0)", 2, "literal@0"],
    ['1+"x" :IF(TRUE,1/0)', 7, "literal@2"],
    ["1+(5):IF(TRUE,1/0)", 6, "literal@2"],
    ["TRUE:NA()", 5, "literal@0"],
    ["A1:IF(TRUE,1/0)", 3, undefined],
    ["(A1):NA()", 5, undefined],
    ["x:NA()", 2, undefined],
    ["5+NA()", 2, undefined],
    ["NA()", 0, undefined],
    ["NA()+A1:5", 0, undefined],
  ];
  cases.forEach(([expr, start, decided]) => it(`${expr} before ${start}: ${String(decided)}`, () => assert.equal(decidedAt(expr, start), decided)));
});

describe("besideRangeOperator", () => {
  it("sees the operator before or after a span, past spaces", () => {
    assert.equal(besideRangeOperator("A1 : IF(1)", 5, 10), true);
    assert.equal(besideRangeOperator("IF(1) :A1", 0, 5), true);
    assert.equal(besideRangeOperator("A1+IF(1)", 3, 8), false);
    assert.equal(besideRangeOperator("", 0, 0), false);
  });
});

/** A grid of numbers with `formula` (body, no `=`) below it; the formula's answer, errors by their code. */
function answerOf(formula: string): unknown {
  const data = Array.from({ length: FORMULA_ROW + 1 }, (_, row) =>
    Array.from({ length: FORMULA_COLUMN + 1 }, (_cell, col) => ({ v: row < GRID_ROWS && col < GRID_COLUMNS ? row * ROW_STEP + col + 1 : "" })),
  );
  const formulaRow = data[FORMULA_ROW];
  if (formulaRow) formulaRow[FORMULA_COLUMN] = { v: `=${formula}` };
  const sheets = [{ name: "Sheet1", data }];
  const [sheet] = sheets.map((each) => calculateSheet(each, sheets, { skipFormatting: true }));
  const value = sheet?.data[FORMULA_ROW]?.[FORMULA_COLUMN];
  return errorCodeOf(value) ?? value;
}

describe("the engine: a range operator with a value for an operand", () => {
  const answers: readonly (readonly [string, unknown])[] = [
    ["SUM(A1:IF(TRUE,5))", "#VALUE!"],
    ["SUM(A1:CHOOSE(1,5))", "#VALUE!"],
    ["SUM(A1:IFS(TRUE,5))", "#VALUE!"],
    ["SUM(A1:SWITCH(1,1,5))", "#VALUE!"],
    ["A1:IF(TRUE,5)", "#VALUE!"],
    ["SUM(IF(TRUE,1):IF(TRUE,2))", "#VALUE!"],
    ["SUM(A1:5)", "#VALUE!"],
    ["SUM(A1:(5))", "#VALUE!"],
    ["SUM(A1:TRUE)", "#VALUE!"],
    ["SUM(A1:IF(TRUE,1/0))", "#DIV/0!"],
    ["SUM(5:IF(TRUE,1/0))", "#VALUE!"],
    ["1/0+A1:IF(TRUE,5)", "#DIV/0!"],
    ["#REF!:CHOOSE(1,5)", "#REF!"],
    ["NA()+5:IF(TRUE,1)", "#N/A"],
    ["#N/A+5:IF(TRUE,1)", "#N/A"],
    ["A1:IF(TRUE,5)+NA()", "#VALUE!"],
    ["NA()+IF(TRUE,5):A1", "#N/A"],
    ["IF(TRUE,5):IF(TRUE,NA())", "#VALUE!"],
    ["SUM(A1:IF(TRUE,B2))", 26],
    ["SUM(A1:CHOOSE(2,A1,B2))", 26],
    ["SUM(A1:INDEX(A1:C4,2,2))", 26],
    ["SUM(A1:B)", "#NAME?"],
    ['A1&":5"', "1:5"],
    ['TIMEVALUE("1:5")', answerOf("TIME(1,5,0)")],
  ];
  answers.forEach(([formula, expected]) => it(`=${formula} answers ${String(expected)}`, () => assert.deepEqual(answerOf(formula), expected)));
});

/** What Excel answers for a generated range: its left operand's error, else #VALUE! for a value on the
 *  left, else the right's error, else #VALUE! for a value on the right, else the range of the two cells. */
function expectedAnswer(generated: GeneratedRange): unknown {
  const failing = [generated.first, generated.last].find((end) => end.kind !== "reference");
  if (failing === undefined) return answerOf(generated.written ?? "");
  const code = failing.kind === "value" ? "#VALUE!" : failing.text.includes("1/0") ? "#DIV/0!" : "#N/A";
  // COUNTA counts an error value as one value.
  return generated.formula.startsWith("COUNTA(") ? 1 : code;
}

describe(`rangeOperandValues: generated ranges (RANGE_OPERAND_SEED=${SEED})`, () => {
  it("a range answers as Excel reads its two operands", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => generatedRange(random)).forEach((generated) => {
      assert.deepEqual(answerOf(generated.formula), expectedAnswer(generated), `${generated.formula} (RANGE_OPERAND_SEED=${SEED})`);
    });
  });
});
