// A value beside the range operator: Excel's `:` takes a reference on each side and answers #VALUE! for
// anything else, where a value used to be joined as text (`A1:IF(TRUE,5)` read `1:5` as a time). Rerun the
// generated part with RANGE_OPERAND_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook, errorCodeOf } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { findCellRefs } from "../../src/engine/expressionText.ts";
import { besideRangeOperator, rangeStart, valueBeforeRangeOperator, valueBesideRangeOperator } from "../../src/engine/rangeOperandValues.ts";
import { generatedRange, type GeneratedRange } from "./rangeOperandGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env.RANGE_OPERAND_SEED ?? Date.now() % 100000);
const FORMULA_COUNT = 300;
const GRID_ROWS = 4;
const GRID_COLUMNS = 3;
const FORMULA_ROW = 5;
const FORMULA_COLUMN = 5;
const ROW_STEP = 10;

const valueAt = (expr: string): number => valueBesideRangeOperator(expr, findCellRefs(expr));

describe("valueBesideRangeOperator: a value joined to a reference or a value", () => {
  const found: readonly (readonly [string, number])[] = [
    ["A1:5", 2],
    ["A1 : 5", 3],
    ['A1:"x"', 2],
    ["A1:true", 2],
    ["A1:TRUE", 2],
    ["A1:2.5", 2],
    ["A1:-1", 2],
    ["A1:(5)", 2],
    ["A1:(1+2)", 2],
    ["5:A1", 1],
    ['"x":A1', 3],
    ["(5):A1", 3],
    ["false:Sheet2!B2", 5],
    ["1.5:2", 3],
    ["(5):(5)", 3],
    ["5:(5)", 1],
    ["SUM(B1,A1:5)", 9],
    ["1+A1:5", 4],
  ];
  found.forEach(([expr, colon]) => it(`${expr} has a value at its range operator`, () => assert.equal(valueAt(expr), colon)));
});

describe("valueBesideRangeOperator: ranges left alone", () => {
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
  ];
  kept.forEach((expr) => it(`${JSON.stringify(expr)} has none`, () => assert.equal(valueAt(expr), -1)));
});

describe("valueBeforeRangeOperator: a value read before the call after a range operator", () => {
  const cases: readonly (readonly [string, number, number])[] = [
    ["5:IF(TRUE,1/0)", 2, 0],
    ['1+"x" :IF(TRUE,1/0)', 7, 2],
    ["1+(5):IF(TRUE,1/0)", 6, 2],
    ["TRUE:NA()", 5, 0],
    ["A1:IF(TRUE,1/0)", 3, -1],
    ["(A1):NA()", 5, -1],
    ["x:NA()", 2, -1],
    ["5+NA()", 2, -1],
    ["NA()", 0, -1],
  ];
  cases.forEach(([expr, start, rangeAt]) => it(`${expr} at ${start} gives ${rangeAt}`, () => assert.equal(valueBeforeRangeOperator(expr, start), rangeAt)));
});

describe("besideRangeOperator", () => {
  it("sees the operator before or after a span, past spaces", () => {
    assert.equal(besideRangeOperator("A1 : IF(1)", 5, 10), true);
    assert.equal(besideRangeOperator("IF(1) :A1", 0, 5), true);
    assert.equal(besideRangeOperator("A1+IF(1)", 3, 8), false);
    assert.equal(besideRangeOperator("", 0, 0), false);
  });
});

describe("rangeStart: where the range's left operand starts", () => {
  const starts: readonly (readonly [string, number, number])[] = [
    ["1+A1:5", 4, 2],
    ["1+Sheet2!A1:5", 11, 2],
    ['1+"a:b":A1', 7, 2],
    ["1+(2+3):A1", 7, 2],
    ["1+12.5:A1", 6, 2],
    [":A1", 0, 0],
  ];
  starts.forEach(([expr, colon, start]) =>
    it(`${expr} from ${colon} starts at ${start}`, () => assert.equal(rangeStart(expr, colon, findCellRefs(expr)), start)),
  );
});

/** A grid of numbers with `formula` (body, no `=`) below it; the formula's answer, errors by their code. */
function answerOf(formula: string): unknown {
  const data = Array.from({ length: FORMULA_ROW + 1 }, (_, row) =>
    Array.from({ length: FORMULA_COLUMN + 1 }, (_cell, col) => ({ v: row < GRID_ROWS && col < GRID_COLUMNS ? row * ROW_STEP + col + 1 : "" })),
  );
  const formulaRow = data[FORMULA_ROW];
  if (formulaRow) formulaRow[FORMULA_COLUMN] = { v: `=${formula}` };
  const [sheet] = calculateWorkbook([{ name: "Sheet1", data }], { skipFormatting: true });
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
