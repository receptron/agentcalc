// Excel's range operator: the first operand of a range chain that is no reference decides (its error, else #VALUE!);
// with every operand a reference, the answer is the area they bound. One classifier (rangeOperands.ts) says what each
// operand is, and every place that asks "is this a range" asks it. Rerun the generated part with RANGE_OPERATOR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook, errorCodeOf } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { isRangeWithNonReference, loneSheetSpans, rangeChains, wholeReference } from "../../src/engine/rangeOperands.ts";
import { readsAsRange } from "../../src/engine/functions/cashFlowArgument.ts";
import { isCellReferenceArgument } from "../../src/engine/cellReferenceArgument.ts";
import { generatedChain } from "./rangeOperatorGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["RANGE_OPERATOR_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 400;
const GRID_SIZE = 3;
const FORMULA_ROW = 5;
const FORMULA_COLUMN = 5;
const OTHER_SHEET_SCALE = 10;
const NEGATIVE_FIRST_CELL = -20;

/** Each chain of `text` written as `operand=kind` joined by ` : `. */
function chainsOf(text: string): string[] {
  const tokens = formulaTokens(text);
  const written = (first: number, last: number): string =>
    tokens
      .slice(first, last + 1)
      .map((token) => token.text)
      .join("");
  return rangeChains(tokens).map(({ operands }) => operands.map(({ first, last, kind }) => `${written(first, last)}=${kind}`).join(" : "));
}

describe("rangeOperands: what each operand is", () => {
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["A1:B2", ["A1=reference : B2=reference"]],
    ["$A$1:b2", ["$A$1=reference : b2=reference"]],
    ["1:3", ["1=reference : 3=reference"]],
    ["$1:$3", ["$1=reference : $3=reference"]],
    ["A:C", ["A=reference : C=reference"]],
    ["A:C:E1", ["A=reference : C=reference : E1=reference"]],
    ["A:C:E", ["A=reference : C=reference : E=name"]],
    ["A1:5", ["A1=reference : 5=literal"]],
    ["5:A1", ["5=literal : A1=reference"]],
    ["A1:B", ["A1=reference : B=name"]],
    ["A1:2.5", ["A1=reference : 2.5=literal"]],
    ['A1:"x"', ['A1=reference : "x"=literal']],
    ["A1:TRUE", ["A1=reference : TRUE=literal"]],
    ["A1:{1,2}", ["A1=reference : {1,2}=literal"]],
    ["A1:-1", ["A1=reference : -1=literal"]],
    ["A1:-B2", ["A1=reference : -B2=calculation"]],
    ["A1:#N/A", ["A1=reference : #N/A=error"]],
    ["A1:(5)", ["A1=reference : (5)=literal"]],
    ["A1:(-5)", ["A1=reference : (-5)=literal"]],
    ["(A1):B2", ["(A1)=reference : B2=reference"]],
    ["((A1)):B2", ["((A1))=reference : B2=reference"]],
    ["(A1+0):B2", ["(A1+0)=calculation : B2=reference"]],
    ["A1:(B2+1)", ["A1=reference : (B2+1)=calculation"]],
    ["(A1,B1):C3", ["(A1,B1)=name : C3=reference"]],
    ["():A1", ["()=name : A1=reference"]],
    ["(A1:B2):C3", ["A1=reference : B2=reference", "(A1:B2)=reference : C3=reference"]],
    ["(A1:5):B2", ["A1=reference : 5=literal", "(A1:5)=calculation : B2=reference"]],
    ["(A1:#N/A):B2", ["A1=reference : #N/A=error", "(A1:#N/A)=error : B2=reference"]],
    ["IF(TRUE,A1):B2", ["IF(TRUE,A1)=call : B2=reference"]],
    ["x:5", ["x=name : 5=literal"]],
    ["XFE1:A1", ["XFE1=name : A1=reference"]],
    ["Sheet2!A1:B2", ["Sheet2!A1=reference : B2=reference"]],
    ["'My Sheet'!A1:B2", ["'My Sheet'!A1=reference : B2=reference"]],
    ["Sheet2!TRUE:A1", ["Sheet2!TRUE=name : A1=reference"]],
    ["Sheet1:Sheet3!A1:5", ["Sheet1:Sheet3!A1=reference : 5=literal"]],
    ["TRUE:Sheet2!B2", []],
    ["Jan:Sheet2!B2", []],
    ["5:Sheet2!B2", ["5=literal : Sheet2!B2=reference"]],
    ["C3:B3:(5)", ["C3=reference : B3=reference : (5)=literal"]],
    ["A1 : B2", ["A1=reference : B2=reference"]],
    ["A1:B2 B1:C3", ["A1=reference : B2=reference", "B1=reference : C3=reference"]],
    ["SUM(B1,A1:5)", ["A1=reference : 5=literal"]],
    ["-A1:B2", ["A1=reference : B2=reference"]],
    ["(A1:B2", ["A1=reference : B2=reference"]],
  ];
  cases.forEach(([text, chains]) => {
    it(`${text}`, () => assert.deepEqual(chainsOf(text), chains));
  });
});

describe("rangeOperands: text holding no readable range chain", () => {
  const none: readonly string[] = ["", ":", "A1:", ":A1", "::", "A1)):B2", '"A1:5"', "'a:b'!A1", "A1+B2", "5", "A1:)", "(:A1)"];
  none.forEach((text) => {
    it(`${JSON.stringify(text)} has none`, () => assert.deepEqual(chainsOf(text), []));
  });
});

describe("wholeReference and isRangeWithNonReference", () => {
  const references: readonly string[] = ["A1", " A1 ", "A1:B2", "(A1)", "(A1:B2)", "Sheet2!A1:B2", "Sheet1:Sheet3!A1", "1:3", "A:A", "A1:B2:C3"];
  references.forEach((text) => {
    it(`${JSON.stringify(text)} is a whole reference`, () => assert.notEqual(wholeReference(formulaTokens(text)), null));
  });
  const others: readonly string[] = ["", "5", "A", "A1:5", "IF(TRUE,A1):B2", "(A1,B1)", "A1+B2", "A1:B2 B1", "SUM(A1:B2)", "XFE1"];
  // Two nested groups at the same index of different slices, one a reference and one a calculation, each large enough to be remembered.
  const nested = "A1:(B2:(A1:A1:A1:A1:A1:A1:A1:A1):(C3:(1+1+1+1+1+1+1+1)))";
  it(`${nested} is no whole reference`, () => assert.equal(wholeReference(formulaTokens(nested)), null));
  others.forEach((text) => {
    it(`${JSON.stringify(text)} is no whole reference`, () => assert.equal(wholeReference(formulaTokens(text)), null));
  });
  const withNonReference: readonly (readonly [string, boolean])[] = [
    ["A1:5", true],
    ["IF(TRUE,5):B2", true],
    ["A1:IF(TRUE,A1:B2)", true],
    ["A1:#N/A", true],
    ["(A1+0):B2", true],
    ["A1:B2", false],
    ["A1", false],
    ["5", false],
    ["SUM(A1:5)", false],
    ["A1:B2*2", false],
  ];
  withNonReference.forEach(([text, expected]) => {
    it(`${text} is ${expected ? "" : "not "}a range with a non-reference`, () => assert.equal(isRangeWithNonReference(formulaTokens(text)), expected));
  });
});

describe("readsAsRange (NPV, IRR, MIRR) and isCellReferenceArgument (aggregates)", () => {
  const ranges: readonly (readonly [string, boolean])[] = [
    ["A1:B2", true],
    ["(A1:B2)", true],
    ["(A1:A2,B1:B2)", true],
    ["A1:A3*2", true],
    ["{1,2}", true],
    ["Sheet1:Sheet2!A1", true],
    ["IF(TRUE,5):B2", false],
    ["A1:5", false],
    ["(A1+0):B2", false],
    ["C3:B3:(5)", false],
    ["5", false],
  ];
  ranges.forEach(([arg, expected]) => {
    it(`${arg} ${expected ? "is" : "is not"} read as a range`, () => assert.equal(readsAsRange(arg), expected));
  });
  const cellArguments: readonly (readonly [string, boolean])[] = [
    ["A1:B2", true],
    ["Data!A1:B3", true],
    ["(A1:B2)", false],
    ["A:A", false],
    ["1:Sheet2!B2", false],
    ["IF(TRUE,5):Sheet2!B2", false],
  ];
  cellArguments.forEach(([arg, expected]) => {
    it(`${arg} ${expected ? "is" : "is not"} a cell reference argument`, () => assert.equal(isCellReferenceArgument(arg), expected));
  });
});

/** A sheet of numbers in A1:C3 (A1 negative, so IRR has a root), Sheet2 the same times ten. */
function grid(scale: number): { v: number | string }[][] {
  return Array.from({ length: FORMULA_ROW + 1 }, (_, row) =>
    Array.from({ length: FORMULA_COLUMN + 1 }, (_cell, col) => ({ v: row < GRID_SIZE && col < GRID_SIZE ? (row * GRID_SIZE + col + 1) * scale : "" })),
  );
}

/** What `formula` (a body, no `=`) answers on Sheet1, errors by their code. */
function answerOf(formula: string): unknown {
  const data = grid(1);
  const [firstRow, formulaRow] = [data[0], data[FORMULA_ROW]];
  if (firstRow) firstRow[0] = { v: NEGATIVE_FIRST_CELL };
  if (formulaRow) formulaRow[FORMULA_COLUMN] = { v: `=${formula}` };
  const [sheet] = calculateWorkbook(
    [
      { name: "Sheet1", data },
      { name: "Sheet2", data: grid(OTHER_SHEET_SCALE) },
    ],
    { skipFormatting: true },
  );
  const value = sheet?.data[FORMULA_ROW]?.[FORMULA_COLUMN];
  return errorCodeOf(value) ?? value;
}

/** The text of each lone span of `text`. */
function loneIn(text: string): string[] {
  const tokens = formulaTokens(text);
  return loneSheetSpans(tokens).map(({ first, last }) =>
    tokens
      .slice(first, last + 1)
      .map((token) => token.text)
      .join(""),
  );
}

describe("rangeOperands: spans of sheets standing alone", () => {
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["SUM(Sheet2:Sheet3!A1)", ["Sheet2:Sheet3!A1"]],
    ["SUM(Sheet2:Sheet3!A1:B2,C1)", ["Sheet2:Sheet3!A1:B2"]],
    ["SUM(Sheet2:Sheet3!A1 : B2)", ["Sheet2:Sheet3!A1 : B2"]],
    ["SUM(Sheet2:Sheet3!A:A)", ["Sheet2:Sheet3!A:A"]],
    ["SUM('Jan:Mar'!B2)", ["'Jan:Mar'!B2"]],
    ["SUM('Jan:Mar'!B2:B5)", ["'Jan:Mar'!B2:B5"]],
    ["SUM('Jan':'Mar'!B2)", ["'Jan':'Mar'!B2"]],
    ["(Sheet2:Sheet3!A1)+Sheet2:Sheet3!B1", ["Sheet2:Sheet3!A1", "Sheet2:Sheet3!B1"]],
    ["SUM(Sheet2:Sheet3!A1 : #N/A)", []],
    ["SUM(Sheet2:Sheet3!A1:B2:C3)", []],
    ["SUM(A1:Sheet2:Sheet3!B2)", []],
    ["SUM('Jan:Mar'!B2:#N/A)", []],
    ["SUM(Sheet2!A1:B2)", []],
    ["#GETTING_DATA:Sheet2!A2", []],
    ['"Sheet2:Sheet3!A1"', []],
  ];
  it("finds each, its area included, and none joined to more", () => cases.forEach(([text, expected]) => assert.deepEqual(loneIn(text), expected, text)));
});

describe("the engine: the range operator's answers", () => {
  const answers: readonly (readonly [string, unknown])[] = [
    ["(A1+0):B2", "#VALUE!"],
    ["A1:(B2+1)", "#VALUE!"],
    ["SUM((A1+0):B2)", "#VALUE!"],
    ["ROWS(C3:B3:(5))", "#VALUE!"],
    ["ROWS(C3:B3:5)", "#VALUE!"],
    ["ROWS((A1+0):B2)", "#VALUE!"],
    ["ROWS(OFFSET(C3,0,0):IF(TRUE,5))", "#VALUE!"],
    ["SUM(A1:(1/0))", "#DIV/0!"],
    ["SUM(A1:#N/A)", "#N/A"],
    ["SUM(5:#N/A)", "#VALUE!"],
    ["SUM(A3:IF(TRUE,5):#N/A)", "#VALUE!"],
    ['IFERROR(A1:5,"e")', "e"],
    ["COUNT(A1:5)", 0],
    ["IRR(A1:5)", "#VALUE!"],
    ["IRR(IF(TRUE,5):B2)", "#VALUE!"],
    ["MIRR(A1:5,0.1,0.1)", "#VALUE!"],
    ["NPV(0.1,IF(TRUE,5):B2)", 0],
    ["IRR(IF(TRUE,A1):B2)", answerOf("IRR(A1:B2)")],
    ["NPV(0.1,IF(TRUE,A1):B2)", answerOf("NPV(0.1,A1:B2)")],
    ["NPV(0.1,(A1:A2,B1:B2))", answerOf("NPV(0.1,A1,A2,B1,B2)")],
    ["SUM(IF(TRUE,A1):B2)", answerOf("SUM(A1:B2)")],
    ["SUM(INDEX(A1:C3,1,1):IF(TRUE,B3))", answerOf("SUM(A1:B3)")],
    ["SUM(OFFSET(B2,0,0):IF(TRUE,1/0))", "#DIV/0!"],
    ["SUM((A1):(B2))", answerOf("SUM(A1:B2)")],
    ["SUM((A1:IF(1,OFFSET(B2,0,0))))", answerOf("SUM(A1:B2)")],
    ["SUM((A1:CHOOSE(2,B1,5)))", "#VALUE!"],
    ["SUM(1:2)", answerOf("SUM(A1:C2)")],
    ["SUM(A1:IF(TRUE,B2:C3))", answerOf("SUM(A1:C3)")],
    ["SUM(INDEX(A1:B2,0,0):C3)", answerOf("SUM(A1:C3)")],
    ["SUM(A1:INDEX(A1:C3,0,2))", answerOf("SUM(A1:B3)")],
    ["COUNT(IF(TRUE,A1:B2):2.5)", 0],
    ["COUNT(OFFSET(B1,0,0):IF(TRUE,1/0))", 0],
    ["ISREF(INDEX(A1:C3,0,2):A3)", true],
    ["ISREF(TRUE:TRUE)", false],
    ["ISREF(false:TRUE)", false],
    ["AREAS(TRUE:TRUE)", "#VALUE!"],
    ["INDEX(TRUE:TRUE,1,1)", "#VALUE!"],
    ["COUNTA(TRUE:TRUE)", 1],
    ["ISREF(TRU:TRU)", true],
  ];
  it("answers each as the rule says", () => answers.forEach(([formula, expected]) => assert.deepEqual(answerOf(formula), expected, `=${formula}`)));
});

describe(`rangeOperands: generated range chains (RANGE_OPERATOR_SEED=${SEED})`, () => {
  it("a chain answers what its first operand that is no reference makes it, else the range of its cells", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => generatedChain(random)).forEach(({ formula, predicted }) => {
      assert.deepEqual(answerOf(formula), answerOf(predicted), `${formula} vs ${predicted} (RANGE_OPERATOR_SEED=${SEED})`);
    });
  });
});
