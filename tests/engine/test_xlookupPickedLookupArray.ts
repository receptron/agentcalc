// An aggregate reading XLOOKUP whole searches a lookup array that a choice or brackets wrap around a reference as that
// reference, error cells included, as the call alone does; one on a sheet the workbook does not have is left to the
// whole call, which answers #REF!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A4 hold 1, "x", #N/A and a blank; B1:B4 the answers.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: "x" }, { v: 20 }],
  [{ v: "=NA()" }, { v: 30 }],
  [{ v: null }, { v: 40 }],
];

/** What each formula answers, one per row below the stored rows of sheet S, so a bare reference names S's cells. */
function answersOnS(formulas: readonly string[]): CellValue[] {
  const data = [...STORED_ROWS, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return formulas.map((_, row) => sheet?.data[STORED_ROWS.length + row]?.[0] ?? null);
}

/** How many times `name` is called while `formula` is calculated on S. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answersOnS([formula]);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.length;
}

// Wrappers naming A1 that also write, or may build, a reference on a sheet the workbook does not have.
const MISSING_BESIDE = [
  "IF(TRUE,A1,Missing!A1)",
  'IFERROR(INDIRECT("Missing!A1"),A1)',
  "CHOOSE(1,A1,Missing!A1)",
  "SWITCH(1,1,A1,Missing!A1)",
  "IFS(TRUE,A1,FALSE,Missing!A1)",
];
const AGGREGATES = ["SUM", "AVERAGE", "MIN", "MAX", "PRODUCT"];

const WRAPPERS = ["%", "IF(TRUE,%)", "(%)", "CHOOSE(1,%)", "IFERROR(1/0,%)", "LET(q,%,q)", "IF(FALSE,0,%)"];
const LOOKED_UP: readonly (readonly [string, string])[] = [
  ["A1:A4", "B1:B4"],
  ["S!A1:A4", "S!B1:B4"],
  ["A3", "B3"],
  ["S!A3", "S!B3"],
];
const LOOKUP_VALUES = ["1", '"x"', "8", "0", "-1"];
const MODES = ["", ",0", ",1", ",-1", ",2", ",1,-1", ",-1,-1"];

/** Every XLOOKUP of the grid: each lookup value, wrapped lookup array and mode, with if_not_found 99. */
const GRID = LOOKED_UP.flatMap(([lookupArray, returnArray]) =>
  WRAPPERS.flatMap((wrapper) =>
    LOOKUP_VALUES.flatMap((value) => MODES.map((mode) => `XLOOKUP(${value},${wrapper.replace("%", lookupArray)},${returnArray},99${mode})`)),
  ),
);

describe("an aggregate over XLOOKUP whose lookup array wraps a reference", () => {
  it("answers what the call alone answers", () => {
    const alone = answersOnS(GRID.map((call) => `=${call}`));
    const summed = answersOnS(GRID.map((call) => `=SUM(${call})`));
    GRID.forEach((call, at) => assert.equal(summed[at], alone[at], call));
  });

  it("searches the reference's error cell, as an approximate match reads it", () => {
    const [alone, summed] = answersOnS(["=XLOOKUP(8,IF(TRUE,A3),B3,9,1)", "=SUM(XLOOKUP(8,IF(TRUE,A3),B3,9,1))"]);
    assert.equal(alone, 30);
    assert.equal(summed, 30);
  });

  it("leaves a wrapper that also names a missing sheet to the whole call", () => {
    MISSING_BESIDE.forEach((lookupArray) =>
      [",0", ",1"].forEach((mode) => {
        const call = `XLOOKUP(1,${lookupArray},B1,99${mode})`;
        const answers = answersOnS([`=${call}`, ...AGGREGATES.map((name) => `=${name}(${call})`)]);
        answers.forEach((answer, at) => assert.equal(answer, answers[0], `${at} ${call}`));
      }),
    );
  });

  it("still picks through a wrapper whose missing sheet is only in an INDIRECT left unread", () => {
    const call = 'XLOOKUP(1,IF(TRUE,A1,INDIRECT("Missing!A1")),B1,99)';
    assert.deepEqual(answersOnS([`=${call}`, `=SUM(${call})`]), [10, 10]);
  });

  it("keeps the cell a safe INDIRECT wrapper picks for a function reading the reference", () => {
    const call = 'XLOOKUP(1,IF(TRUE,A1,INDIRECT("S!A1")),C1,99)';
    const forms = [`=${call}`, `=COUNTA(${call})`, `=COUNTBLANK(${call})`, `=ROW(${call})`, `=ISREF(${call})`];
    assert.deepEqual(answersOnS(forms), [0, 0, 1, 1, true]);
  });

  it("reads the lookup value once and decides no choice beside a missing sheet", () => {
    assert.equal(callsOf("SPARKLINE", '=IF(SUM(XLOOKUP(LEN(SPARKLINE({1,2}))*0+1,A1,B1,99)),"","")'), 1);
    assert.equal(callsOf("SPARKLINE", '=IFERROR(SUM(XLOOKUP(1,IF(LEN(SPARKLINE({1,2}))=0,A1,Missing!A1),B1,99)),"")'), 0);
  });

  it("decides no choice ahead that it then searches as written", () => {
    ['IF(LEN(SPARKLINE({1,2}))=0,A1,INDIRECT("S!A1"))', "IF(LEN(SPARKLINE({1,2}))=0,1,2)"].forEach((lookupArray) => {
      const call = `XLOOKUP(1,${lookupArray},B1,99)`;
      assert.equal(callsOf("SPARKLINE", `=SUM(${call})`), callsOf("SPARKLINE", `=${call}`), call);
    });
  });

  it("calculates the lookup array's choice only where the call alone reaches it", () => {
    assert.equal(callsOf("SPARKLINE", '=IFERROR(SUM(XLOOKUP(ABS(),IF(LEN(SPARKLINE({1,2}))=0,A1),B1,99)),"")'), 0);
    assert.equal(callsOf("SPARKLINE", '=IF(SUM(XLOOKUP(8,IF(LEN(SPARKLINE({1,2}))=0,A1),{1},99,1)),"","")'), 1);
  });

  it("leaves a lookup array on a missing sheet to the whole call", () => {
    ["IF(TRUE,INDEX(Missing!A1,1))", "IF(TRUE,A1:A2,Missing!A1)"].forEach((lookupArray) => {
      [",0", ",1"].forEach((mode) => {
        const call = `XLOOKUP(8,${lookupArray},B1,9${mode})`;
        assert.deepEqual(answersOnS([`=${call}`, `=SUM(${call})`]), ["#REF!", "#REF!"], call);
      });
    });
  });
});
