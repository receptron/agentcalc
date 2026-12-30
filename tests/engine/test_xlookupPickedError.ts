// An aggregate reading XLOOKUP whole answers the error its lookup array calculates to, as the call alone does, rather
// than its if_not_found or a cell an approximate search picks (#557): a draw that fails, a deterministic calculation
// that fails, one naming an error and a written error alike. A lookup array that is a reference, or a table holding an
// error among other cells, still falls back.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { failsAsLookupArray } from "../../src/engine/functions/lookupArrayError.ts";
import { REF_ERROR, spreadsheetError, type SpreadsheetErrorCode } from "../../src/engine/spreadsheet-errors.ts";
import { xlookupChosenArgument } from "../../src/engine/functions/xlookup.ts";
import type { FunctionContext } from "../../src/engine/registry.ts";

const STORED = { name: "S", data: [[{ v: 1 }, { v: null }, { v: 9 }, { v: "=NA()" }]] };

const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

const FAILING_LOOKUPS = [
  "RANDARRAY(-1)",
  "SEQUENCE(-1)",
  "NA()",
  "1/0",
  "{#N/A}",
  "IF(TRUE,NA())",
  "IF(TRUE,#N/A)",
  "INDEX(S!D1,2)",
  "IF(TRUE,#VALUE!)",
  "IFS(TRUE,#DIV/0!)",
];
const APPROXIMATE_FAILING = ["SEQUENCE(-1)", "{#N/A}", "IF(TRUE,#VALUE!)"];
const READERS = ["SUM(%s)", "AVERAGE(%s)", "MAX(%s)", "LET(v,%s,SUM(v))"];

const lookup = (array: string): string => `XLOOKUP(1,${array},S!B1,9)`;

/** Asserts that every aggregate reading `call(array)` answers the error the call alone answers, for each failing array. */
const answersAsAlone = (call: (array: string) => string, arrays: readonly string[]): void =>
  arrays.forEach((array) => {
    const alone = answer(`=${call(array)}`);
    assert.match(String(alone), /^#/, array);
    READERS.forEach((reader) => assert.equal(answer(`=${reader.replace("%s", call(array))}`), alone, `${reader} ${call(array)}`));
    // COUNT passes over an error, so it reads the call as its error written alone (0, where the fallback counts 1); a
    // thrown #REF! fails it whole, as a missing sheet's may.
    const counted = alone === REF_ERROR.code ? alone : answer(`=COUNT(${String(alone)})`);
    assert.equal(answer(`=COUNT(${call(array)})`), counted, `COUNT ${call(array)}`);
  });

describe("an aggregate reading XLOOKUP over a lookup array that fails", () => {
  it("answers the error the call alone answers", () => answersAsAlone(lookup, FAILING_LOOKUPS));

  it("answers that error where an approximate search would pick a cell, with or without an if_not_found", () => {
    answersAsAlone((array) => `XLOOKUP(8,${array},S!B1,9,1)`, APPROXIMATE_FAILING);
    answersAsAlone((array) => `XLOOKUP(8,${array},S!B1,,1)`, APPROXIMATE_FAILING);
  });

  it("falls back where the lookup array is a reference or a table holding an error", () => {
    ["XLOOKUP(1,S!D1,S!B1,9)", "XLOOKUP(1,{#N/A,2},S!B1:C1,9)", "XLOOKUP(1,{2},S!B1,9)"].forEach((call) => assert.equal(answer(`=SUM(${call})`), 9, call));
    ["XLOOKUP(8,{#N/A,2},S!B1:C1,S!C1)", "XLOOKUP(8,S!D1,S!B1,S!C1)"].forEach((call) => assert.equal(answer(`=ISREF(${call})`), true, call));
  });
});

describe("a lookup array that finds nothing", () => {
  it("is calculated no more often to pick the if_not_found than to answer the whole call", () => {
    const abs = functionRegistry.get("ABS");
    assert.ok(abs);
    const calls = { count: 0 };
    functionRegistry.register({ ...abs, handler: (args, context) => ((calls.count += 1), abs.handler(args, context)) });
    const counted = (formula: string): number => ((calls.count = 0), answer(formula), calls.count);
    try {
      const picked = counted("=SUM(XLOOKUP(9,ABS(SEQUENCE(3)),S!A1:A3,7))");
      assert.ok(picked <= counted("=SUM(XLOOKUP(9,ABS(SEQUENCE(3)),S!A1:A3))"), String(picked));
      const across = counted("=SUM(XLOOKUP(9,ABS(SEQUENCE(1,3)),S!A1:C1,7))");
      assert.ok(across <= counted("=SUM(XLOOKUP(9,ABS(SEQUENCE(1,3)),S!A1:C1))"), String(across));
    } finally {
      functionRegistry.register(abs);
    }
  });
});

const FAILING_PAIRS: [SpreadsheetErrorCode, string | null][] = [
  ["#N/A", null],
  ["#N/A", "#N/A"],
  ["#REF!", "#REF!"],
];
const CELL_PAIRS: [SpreadsheetErrorCode, string][] = [
  ["#N/A", "S!D1"],
  ["#N/A", "#REF!"],
  ["#N/A", ""],
  ["#VALUE!", "IF(TRUE,#VALUE!)"],
];

describe("failsAsLookupArray", () => {
  it("fails a lookup array naming no reference, or naming the very error it answers", () => {
    FAILING_PAIRS.forEach(([code, named]) => assert.equal(failsAsLookupArray(spreadsheetError(code), named), true, `${code} ${String(named)}`));
  });

  it("keeps a reference to an error cell, or one naming another error, a cell to pick over", () => {
    CELL_PAIRS.forEach(([code, named]) => assert.equal(failsAsLookupArray(spreadsheetError(code), named), false, `${code} ${named}`));
  });
});

const PICK_TABLES: Record<string, CellValue[][]> = {
  "{#N/A,2}": [[spreadsheetError("#N/A"), 2]],
  "{#N/A;2}": [[spreadsheetError("#N/A")], [2]],
};

/** A context reading `PICK_TABLES` as the tables their texts answer, D1 as an error cell, counting each table read. */
function pickContext(reads: { count: number }): FunctionContext {
  const table = (text: string): CellValue[][] => ((reads.count += 1), PICK_TABLES[text] ?? [[0]]);
  return {
    functionName: "XLOOKUP",
    getCellValue: (reference) => (reference === "D1" ? spreadsheetError("#N/A") : 0),
    getRangeValues: (reference) => (reference === "D1" ? [spreadsheetError("#N/A")] : []),
    evaluateFormula: () => 0,
    getRangeGrid: table,
    getCalledTableKeepingBlanks: table,
  };
}

describe("xlookupChosenArgument over a lookup array holding an error", () => {
  it("picks the if_not_found over a table of several cells, reading it once per reader", () => {
    [
      ["{#N/A,2}", "B1:C1"],
      ["{#N/A;2}", "B1:B2"],
    ].forEach(([array = "", returned = ""]) => {
      const reads = { count: 0 };
      assert.equal(xlookupChosenArgument(["8", array, returned, "C1"], pickContext(reads)), "C1", array);
      assert.equal(reads.count, 2, array);
    });
  });

  it("picks the if_not_found over a reference to an error cell", () => {
    assert.equal(xlookupChosenArgument(["8", "D1", "B1", "C1"], pickContext({ count: 0 })), "C1");
  });
});
