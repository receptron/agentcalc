// An aggregate reading XLOOKUP whole searches its lookup array as the call alone does: brackets, or a choice, around a
// reference as that reference, error cells included.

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

const WRAPPERS = [
  "%",
  "IF(TRUE,%)",
  "(%)",
  "((%))",
  "CHOOSE(1,%)",
  "CHOOSE(2,0,%)",
  "IF(FALSE,0,%)",
  "IF(1,%)",
  "if(0.0,0,%)",
  "IF(true,CHOOSE(1,(%)),0)",
  "CHOOSE(01,%)",
];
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

  it("answers under each aggregate what the call alone answers for a wrapper also naming a missing sheet", () => {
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

  it("keeps the cell picked beside an unused branch on a missing sheet for a function reading the reference", () => {
    const call = "XLOOKUP(1,IF(TRUE,A1,Missing!A1:A2),C1,99,0)";
    const forms = [`=${call}`, `=COUNTA(${call})`, `=COUNTBLANK(${call})`, `=ISREF(${call})`, `=ROW(${call})`];
    assert.deepEqual(answersOnS(forms), [0, 0, 1, true, 1]);
  });

  // Alone, the call reads a choice answering a value twice at its range place, once for a reference and once for the
  // value; under SUM the pick reads it once. Each ceiling is how often the call alone read it before.
  it("calculates nothing ahead: a choice it cannot decide from its text runs no more often under SUM than alone", () => {
    const ceilings: readonly (readonly [string, number])[] = [
      ["IF(LEN(SPARKLINE({1,2}))=0,1,S!A1)", 3],
      ['IF(LEN(SPARKLINE({1,2}))=0,A1,INDIRECT("S!A1"))', 2],
      ["IF(LEN(SPARKLINE({1,2}))=0,1,2)", 2],
    ];
    ceilings.forEach(([lookupArray, ceiling]) => {
      const call = `XLOOKUP(1,${lookupArray},B1,99)`;
      const [alone, summed] = [callsOf("SPARKLINE", `=${call}`), callsOf("SPARKLINE", `=SUM(${call})`)];
      assert.ok(alone <= ceiling && summed <= alone, `${call}: ${alone} alone, ${summed} under SUM`);
      assert.deepEqual(answersOnS([`=${call}`, `=SUM(${call})`]), [10, 10], call);
    });
  });

  it("reads the lookup value once and leaves the branch a literal condition skips uncalculated", () => {
    const call = "XLOOKUP(LEN(SPARKLINE({1,2}))*0+1,IF(TRUE,A1,IF(LEN(SPARKLINE({1,2}))=0,A1)),B1,99)";
    [`=${call}`, `=SUM(${call})`, `=COUNTA(${call})`, `=ROW(${call})`].forEach((formula) => assert.equal(callsOf("SPARKLINE", formula), 1, formula));
  });

  it("answers #REF! alone and under SUM for a lookup array picking a missing sheet", () => {
    ["IF(TRUE,Missing!A1)", "CHOOSE(2,A1,(Missing!A1:A2))", "IF(TRUE,A1:A2,Missing!A1)"].forEach((lookupArray) => {
      [",0", ",1"].forEach((mode) => {
        const call = `XLOOKUP(8,${lookupArray},B1,9${mode})`;
        assert.deepEqual(answersOnS([`=${call}`, `=SUM(${call})`]), ["#REF!", "#REF!"], call);
      });
    });
  });
});

describe("the literal a lookup array's choice is decided by", () => {
  it("reads a subnormal IF condition as FALSE, as IF does", () => {
    const call = `XLOOKUP("x",IF(0.${"0".repeat(310)}1,A1,A2),B1,99+0*LEN(SPARKLINE({1,2})))`;
    assert.deepEqual(answersOnS([`=${call}`, `=SUM(${call})`, `=AVERAGE(${call})`]), [10, 10, 10]);
    assert.equal(callsOf("SPARKLINE", `=SUM(${call})`), callsOf("SPARKLINE", `=${call}`));
  });

  it("reads the lookup array as the engine reads the formula, its literals normalized and intersections resolved", () => {
    const lookupArrays = [
      "IF(0.0000001234567890123456,A3,A1)",
      `IF(0.${"9".repeat(22)},A3,A1)`,
      "IF(1.0000000000000001E0,A3,A1)",
      "CHOOSE(1.0000000000000001,A3,A1)",
      "IF(TRUE,A1:A3 A3:A4)",
    ];
    lookupArrays.forEach((lookupArray) => {
      const call = `XLOOKUP(8,${lookupArray},B3,9,1)`;
      assert.deepEqual(answersOnS([`=${call}`, `=SUM(${call})`]), [30, 30], call);
    });
  });

  it("picks what the call alone searches beside an unused 3-D span over a missing sheet, or another workbook's cell", () => {
    ["Missing:S!A1", "S:Missing!A1", "'Missing:S'!A1", "[1]S!A1", "[Book.xlsx]S!A1"].forEach((span) => {
      const call = `XLOOKUP(1,IF(TRUE,A1,${span}),C1,99,1)`;
      const forms = [`=${call}`, `=COUNTBLANK(${call})`, `=ROW(${call})`, `=ISREF(${call})`, `=COUNTA(${call})`];
      assert.deepEqual(answersOnS(forms), [0, 1, 1, true, 0], call);
    });
  });
});
