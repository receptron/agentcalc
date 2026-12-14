// A sheet-qualified operand of the range operator keeps its sheet, in brackets, beside a call or written plainly
// (`A1:Sheet2!B2`): Excel reads a chain operand by operand, each reference on its own sheet, and references on two
// sheets, or a span of sheets joined to more than its area's end, make the range #VALUE!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook, errorCodeOf } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { chainSheet, rangeChains, type ChainSheet } from "../../src/engine/rangeOperands.ts";
import { joinedOnSheets, withSheetedChainsWritten } from "../../src/engine/rangeOperandBrackets.ts";
import { withSheetSpansWritten } from "../../src/engine/threeDReferences.ts";
import { withSheetNamedOnceAtEnds } from "../../src/engine/sheetRangeEnds.ts";

const GRID_SIZE = 3;
const OTHER_SHEET_SCALE = 10;

/** `chainSheet` of the widest range chain in `text`, the formula's own sheet `own`. */
function sheetOf(text: string, own: string | null): ChainSheet {
  const tokens = formulaTokens(text);
  const widest = rangeChains(tokens).reduce((wide, chain) =>
    chain.operands.length >= wide.operands.length && (chain.operands[0]?.first ?? 0) <= (wide.operands[0]?.first ?? 0) ? chain : wide,
  );
  return chainSheet(tokens, widest, own);
}

describe("chainSheet: the one sheet a chain's references are on", () => {
  const cases: readonly (readonly [string, string | null, ChainSheet])[] = [
    ["(Sheet2!A1):B2", "Sheet2", { sheet: "Sheet2", ends: ["A1", "B2"] }],
    ["(Sheet2!A1):B2", "Sheet1", "two sheets"],
    ["A1:(Sheet1!B2)", "Sheet1", { sheet: "Sheet1", ends: ["A1", "B2"] }],
    ["A1:(sheet1!B2)", "Sheet1", { sheet: "sheet1", ends: ["A1", "B2"] }],
    ["((Sheet2!A1)):Sheet2!B2", null, { sheet: "Sheet2", ends: ["A1", "B2"] }],
    ["Sheet2!A1:B2:(Sheet2!C3)", "Sheet1", { sheet: "Sheet2", ends: ["A1", "B2", "C3"] }],
    ["Sheet2!A1:B2:C3:(Sheet2!D4)", "Sheet1", "two sheets"],
    ["Sheet2!A:B:(Sheet2!C1)", "Sheet1", { sheet: "Sheet2", ends: ["A", "B", "C1"] }],
    ["(Sheet2!A1:B2):C3", "Sheet2", { sheet: "Sheet2", ends: ["A1", "B2", "C3"] }],
    ["('My S'!A1):B2", "My S", { sheet: "'My S'", ends: ["A1", "B2"] }],
    ["(Sheet2!A1):Sheet1!B2:5", "Sheet1", "two sheets"],
    ["(Sheet2!A1):Sheet2!B2:IF(TRUE,C3)", "Sheet1", undefined],
    ["(Sheet2!A1):5", "Sheet2", undefined],
    ["(Sheet2!A1):B2", null, undefined],
    ["(A1):B2", "Sheet1", undefined],
    ["Jan:Mar!A1:(Sheet2!B2)", "Sheet1", "two sheets"],
    ["Jan:Mar!A1:B2", "Sheet1", undefined],
    ["#N/A:Jan:Mar!A1:B2", "Sheet1", undefined],
    ["x:(Sheet2!B2)", "Sheet2", undefined],
    ["A1:Sheet2!B2", "Sheet1", "two sheets"],
    ["A1:Sheet2!B2", "Sheet2", { sheet: "Sheet2", ends: ["A1", "B2"] }],
    ["A:B:Sheet2!C1", "Sheet2", { sheet: "Sheet2", ends: ["A", "B", "C1"] }],
    ["A:Sheet2!C1:D2", "Sheet2", undefined],
    ["A1:Sheet2:Sheet3!B2", "Sheet1", "two sheets"],
    ["Sheet2:Sheet3!A1:B2:C3", "Sheet2", "two sheets"],
    ["Sheet2:Sheet3!A:A", "Sheet2", undefined],
  ];
  cases.forEach(([text, own, expected]) => {
    it(`${text} on ${String(own)}`, () => assert.deepEqual(sheetOf(text, own), expected));
  });
});

describe("withSheetedChainsWritten", () => {
  const cases: readonly (readonly [string, string | null, string])[] = [
    ["SUM((Sheet2!A1):C3)", "Sheet2", "SUM(Sheet2!A1:C3)"],
    ["SUM((Sheet2!A1):C3)", "Sheet1", "SUM(#VALUE!)"],
    ["A1:(Sheet1!B2)", "Sheet1", "Sheet1!A1:B2"],
    ["SUM(A1:(Sheet2!C3))+(Sheet2!A1):B1", "Sheet1", "SUM(#VALUE!)+#VALUE!"],
    ["((Sheet2!A1):B2):C3", "Sheet2", "Sheet2!A1:Sheet2!B2:Sheet2!C3"],
    ["B2:Sheet2!C3:IF(TRUE,D4)", "Sheet1", "#VALUE!"],
    ["SUM(A1:B2)", "Sheet1", "SUM(A1:B2)"],
    ["A1:5:#N/A+Sheet2!A1", "Sheet1", "A1:5:#N/A+Sheet2!A1"],
    ["(A1):B2", "Sheet1", "(A1):B2"],
    ["A1:Sheet2!B2", "Sheet1", "#VALUE!"],
    ["A1:Sheet2!B2", "Sheet2", "Sheet2!A1:B2"],
    ["SUM(Sheet1!A1:Sheet2!B2)", null, "SUM(#VALUE!)"],
    ["Sheet2!A1:sheet2!B2", null, "Sheet2!A1:B2"],
    ["Sheet2!A1:B2:C3", "Sheet2", "Sheet2!A1:Sheet2!B2:Sheet2!C3"],
    ["Sheet2!A1:B2:C3", "Sheet1", "#VALUE!"],
    ["SUM(Sheet2:Sheet3!A:A:B2)", "Sheet1", "SUM(#VALUE!)"],
    ["A1:Sheet2:Sheet3!B2", "Sheet1", "#VALUE!"],
    ["A:B:Sheet2!C1", "Sheet2", "Sheet2!A:Sheet2!B:Sheet2!C1"],
    ["Sheet2!A1:B2", "Sheet1", "Sheet2!A1:B2"],
    ["SUM(Sheet2:Sheet3!A1:B2)", "Sheet1", "SUM(Sheet2:Sheet3!A1:B2)"],
    ["A1:Sheet2!B2", null, "A1:Sheet2!B2"],
    ["5:Sheet2!B2", "Sheet1", "#VALUE!"],
    ["SUM(TRUE:Sheet2!B2)", "Sheet1", "SUM(TRUE:Sheet2!B2)"],
    ["A1:Sheet2!#REF!", "Sheet1", "#REF!"],
    ["Sheet2!A1:C3:#N/A", "Sheet1", "#N/A"],
    ["A1:Sheet2!B2:#N/A", "Sheet1", "#VALUE!"],
    ["A1:Sheet2!B2:#N/A", null, "A1:Sheet2!B2:#N/A"],
    ["A1:Sheet2!B2:IF(TRUE,C3)", "Sheet2", "A1:Sheet2!B2:IF(TRUE,C3)"],
    ["(Sheet2!A1):IF(TRUE,B2)", "Sheet2", "(Sheet2!A1):IF(TRUE,B2)"],
    ['"(Sheet2!A1):C3"', "Sheet1", '"(Sheet2!A1):C3"'],
    ["", "Sheet1", ""],
  ];
  cases.forEach(([body, own, expected]) => {
    it(`${body} on ${String(own)} is ${expected}`, () => assert.equal(withSheetedChainsWritten(body, own), expected));
  });
});

describe("joinedOnSheets: a call's answer written in beside `:`", () => {
  it("keeps the answer's sheet, the formula's own when it names none, in a chain naming a sheet", () => {
    assert.equal(joinedOnSheets("SUM(", "A1", ":Sheet1!B2)", "Sheet1"), "SUM(Sheet1!A1:B2)");
    assert.equal(joinedOnSheets("SUM(", "A1", ":Sheet1!B2)", "Sheet2"), "SUM(#VALUE!)");
    assert.equal(joinedOnSheets("SUM(", "Sheet2!A1", ":B2)", "Sheet1"), "SUM(#VALUE!)");
    assert.equal(joinedOnSheets("SUM(", "Sheet2!A1:B2", ":Sheet2!C3)", "Sheet1"), "SUM(Sheet2!A1:Sheet2!B2:Sheet2!C3)");
    assert.equal(joinedOnSheets("SUM(", "A1", ":My!B2)", "My S"), "SUM(#VALUE!)");
    assert.equal(joinedOnSheets("", "A1", ":'My S'!B2", "My S"), "'My S'!A1:B2");
    assert.equal(joinedOnSheets("(Sheet2!A1):", "B2", ":OFFSET(C3,0,0)", "Sheet2"), "(Sheet2!A1):(Sheet2!B2):OFFSET(C3,0,0)");
  });

  it("is null where nothing names a sheet, the sheet is unknown, or the answer is no reference", () => {
    assert.equal(joinedOnSheets("SUM(", "A1", ":B2)", "Sheet1"), null);
    assert.equal(joinedOnSheets("SUM(", "A1", ":Sheet2!B2)", null), null);
    assert.equal(joinedOnSheets("SUM(", "#REF!", ":Sheet2!B2)", "Sheet1"), null);
    assert.equal(joinedOnSheets("SUM(", "5", ":Sheet2!B2)", "Sheet1"), null);
    assert.equal(joinedOnSheets("SUM(", "", ":Sheet2!B2)", "Sheet1"), null);
    assert.equal(joinedOnSheets("SUM(1,", "A1", ")+Sheet2!B2", "Sheet1"), null);
  });
});

describe("the passes after it leave a range continued by `:`", () => {
  it("an error literal is no sheet of a span, and two named ends beside `:` stay for the chain", () => {
    assert.equal(withSheetSpansWritten("(B1):#N/A:Sheet2!A2", ["Sheet1", "Sheet2"]), "(B1):#N/A:Sheet2!A2");
    assert.equal(withSheetSpansWritten("#GETTING_DATA:Sheet2!A2", ["Sheet1", "Sheet2"]), "#GETTING_DATA:Sheet2!A2");
    assert.equal(withSheetNamedOnceAtEnds("IF(TRUE,A1):Sheet2!B2:Sheet1!A2"), "IF(TRUE,A1):Sheet2!B2:Sheet1!A2");
    assert.equal(withSheetNamedOnceAtEnds("Sheet2!B2:Sheet2!A2"), "Sheet2!B2:A2");
  });
});

/** A sheet of numbers in A1:C3, Sheet2 the same times ten. */
const grid = (scale: number): { v: number }[][] =>
  Array.from({ length: GRID_SIZE }, (_, row) => Array.from({ length: GRID_SIZE }, (_cell, col) => ({ v: (row * GRID_SIZE + col + 1) * scale })));

/** What `formula` answers in a cell of `host`, errors by their code. */
function answerOn(host: string, formula: string): unknown {
  const sheets = ["Sheet1", "Sheet2"].map((name, index) => ({
    name,
    data: [...grid(index === 0 ? 1 : OTHER_SHEET_SCALE), name === host ? [{ v: `=${formula}` }] : []],
  }));
  const value = calculateWorkbook(sheets, { skipFormatting: true }).find((sheet) => sheet.name === host)?.data[GRID_SIZE]?.[0];
  return errorCodeOf(value) ?? value;
}

describe("the engine: a sheet-qualified operand beside a call or in brackets", () => {
  const answers: readonly (readonly [string, string, unknown])[] = [
    ["Sheet1", "SUM(OFFSET(A1,0,0):Sheet1!B2)", 12],
    ["Sheet2", "SUM(OFFSET(A1,0,0):Sheet1!B2)", "#VALUE!"],
    ["Sheet1", "SUM(IF(TRUE,A1):Sheet2!B2)", "#VALUE!"],
    ["Sheet2", "SUM(IF(TRUE,A1):Sheet2!B2)", 120],
    ["Sheet1", "A1:(Sheet1!B2)", 1],
    ["Sheet2", "A1:(Sheet1!B2)", "#VALUE!"],
    ["Sheet1", "SUM((Sheet2!A1):C3)", "#VALUE!"],
    ["Sheet2", "SUM((Sheet2!A1):C3)", 450],
    ["Sheet2", "SUM(A1:(Sheet2!C3))", 450],
    ["Sheet1", "SUM(OFFSET(Sheet2!A1,0,0):B2)", "#VALUE!"],
    ["Sheet1", "SUM(OFFSET(Sheet2!A1,0,0):Sheet2!B2)", 120],
    ["Sheet1", "SUM((IF(TRUE,Sheet2!C3)):Sheet2!A1)", 450],
    ["Sheet1", "SUM(INDEX(Sheet2!A1:C3,1,1):Sheet2!B2)", 120],
    ["Sheet1", "SUM(Sheet2!A1:B2:(Sheet2!C3))", 450],
    ["Sheet1", "LAMBDA(x,SUM(x:C3))(Sheet2!A1)", "#VALUE!"],
    ["Sheet2", "LAMBDA(x,SUM(x:C3))(Sheet2!A1)", 450],
    ["Sheet1", "SUM(IF(TRUE,A1):B2:OFFSET(Sheet2!C3,0,0))", "#VALUE!"],
    ["Sheet1", "SUM((B1:B3):#N/A:Sheet2!A2:B3)", "#N/A"],
    ["Sheet1", "SUM(OFFSET(A1,1,1,2,2):Sheet2!B2:Sheet1!A2)", "#VALUE!"],
    ["Sheet1", "ISREF((Sheet2!A1):C3)", false],
    ["Sheet1", 'IFERROR(SUM((Sheet2!A1):C3),"e")', "e"],
  ];
  answers.forEach(([host, formula, expected]) => {
    it(`=${formula} on ${host}`, () => assert.deepEqual(answerOn(host, formula), expected));
  });
});

describe("the engine: a range chain written as plain references, each on its own sheet", () => {
  const answers: readonly (readonly [string, string, unknown])[] = [
    ["Sheet1", "SUM(A1:Sheet2!B2)", "#VALUE!"],
    ["Sheet2", "SUM(A1:Sheet2!B2)", 120],
    ["Sheet1", "SUM(Sheet1!A1:Sheet2!B2)", "#VALUE!"],
    ["Sheet2", "SUM(Sheet2!A1:sheet2!B2)", 120],
    ["Sheet1", "SUM(5:Sheet2!B2)", "#VALUE!"],
    ["Sheet1", "SUM(TRUE:Sheet2!B2)", "#REF!"],
    ["Sheet1", "SUM('TRUE':Sheet2!B2)", "#REF!"],
    ["Sheet1", "SUM(A1:Sheet2!#REF!)", "#REF!"],
    ["Sheet1", "SUM(A1:B2:Sheet2!C3)", "#VALUE!"],
    ["Sheet2", "SUM(A1:B2:Sheet2!C3)", 450],
    ["Sheet1", "SUM(Sheet2!A1:B2:C3)", "#VALUE!"],
    ["Sheet2", "SUM(Sheet2!A1:B2:C3)", 450],
    ["Sheet1", "SUM(B:C:Sheet1!C1)", 33],
    ["Sheet2", "SUM(B:C:Sheet1!C1)", "#VALUE!"],
    ["Sheet2", "SUM(Sheet1!A:A:B2)", "#VALUE!"],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:B2)", 132],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:B2:C3)", "#VALUE!"],
    ["Sheet1", "SUM(A1:Sheet1:Sheet2!B2)", "#VALUE!"],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:#N/A)", "#N/A"],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:B2:#N/A)", "#N/A"],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:IF(TRUE,1/0))", "#DIV/0!"],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:INDEX(A1:B2,2,2))", "#VALUE!"],
    ["Sheet1", "SUM(Sheet1:Sheet2!A1:B2:C3:#N/A)", "#VALUE!"],
    ["Sheet1", 'SUM(INDIRECT("Sheet1!A1:Sheet2!B2"))', "#REF!"],
  ];
  answers.forEach(([host, formula, expected]) => {
    it(`=${formula} on ${host}`, () => assert.deepEqual(answerOn(host, formula), expected));
  });
});
