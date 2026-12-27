// An aggregate reading XLOOKUP whole picks from the arguments the evaluator hands the call alone, so an empty cell a
// catcher, a choice, a LET or a reference call answers is searched as that cell, under SUM as alone; the handing a pick
// makes is the one the call then evaluates with, so nothing is decided twice.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

type Grid = (string | number | null)[][];

/** The calculated grid of sheet S holding `rows`. */
function calculated(rows: Grid): CellValue[][] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: rows.map((row) => row.map((v) => ({ v }))) }]);
  return sheet?.data.map((row) => row.slice(0, rows[0]?.length ?? 0)) ?? [];
}

// A1:A3 hold 1, 2, 3 beside 10, 20, 30; A4 is empty beside 40.
const LOOKUP_ROWS: Grid = [
  [1, 10],
  [2, 20],
  [3, 30],
  [null, 40],
];

/** What each formula answers in column A below the lookup rows. */
const answers = (formulas: readonly string[]): CellValue[] =>
  calculated([...LOOKUP_ROWS, ...formulas.map((formula) => [formula, null])])
    .slice(LOOKUP_ROWS.length)
    .map((row) => row[0] ?? null);

const AGGREGATES = ["SUM", "AVERAGE", "MIN", "MAX"];

/** Each formula alone beside it under each aggregate, which reads its one cell as the call answers it. */
function assertAggregatesAgree(calls: readonly string[]): void {
  calls.forEach((call) => {
    const [alone, ...aggregated] = answers([`=${call}`, ...AGGREGATES.map((name) => `=${name}(${call})`)]);
    aggregated.forEach((answer, at) => assert.deepEqual(answer, alone, `${AGGREGATES[at]}(${call})`));
  });
}

const EMPTY_CELL_ARRAYS = [
  "IFNA(A4,0)",
  "IFERROR(A4,0)",
  "IFNA(OFFSET(A1,3,0),0)",
  "IFERROR(INDEX(A1:A4,4),0)",
  "LET(x,A4,x)",
  "IF(A1=1,A4)",
  "IFS(TRUE,A4)",
  "SWITCH(1,1,A4)",
  "IF(TRUE,IFNA(A4,0))",
];

describe("an aggregate over XLOOKUP whose lookup array answers an empty cell", () => {
  it("searches the empty cell, as the call alone does, in every match mode", () => {
    const calls = EMPTY_CELL_ARRAYS.flatMap((array) => ["1", "-1", "0", "2"].map((mode) => `XLOOKUP(1,${array},B4,99,${mode})`));
    assertAggregatesAgree(calls);
    assert.deepEqual(answers(["=SUM(XLOOKUP(1,IFNA(A4,0),B4,99,1))", "=SUM(XLOOKUP(1,IF(A1=1,A4),B4,99,-1))"]), [40, 99]);
  });

  it("reads a calculated lookup value naming an empty cell as that blank", () => {
    const calls = ["XLOOKUP(IF(A1=1,A4),IFNA(C9,0),B4,99,1)", "XLOOKUP(IFNA(A4,0),A4,B4,99)", "XLOOKUP(LET(x,A4,x),IF(A1=1,A4),B4,99)"];
    assertAggregatesAgree(calls);
    assert.deepEqual(answers([`=SUM(${calls[0] ?? ""})`]), [40]);
  });

  it("decides a LAMBDA's choice for each value it is called with", () => {
    const call = "MAP(A1:A3,LAMBDA(x,SUM(XLOOKUP(1,IF(x=1,A4,A1),B4,99,1))))";
    assert.deepEqual(answers([`=SUM(${call})`, `=INDEX(${call},2)`]), [120, 40]);
  });
});

describe("an aggregate over XLOOKUP whose lookup array reaches a missing sheet", () => {
  it("answers the #REF! the call alone answers", () => {
    const calls = [
      "XLOOKUP(8,IF(TRUE,INDEX(Missing!A1,1)),B1,9,1)",
      'XLOOKUP(8,IF(TRUE,INDIRECT("Missing!A1")),B1,9,1)',
      "XLOOKUP(1,IF(TRUE,A1:A2,Missing!A1),B1:B2,INDEX(C1:C2,1))",
      'XLOOKUP(1,IF(TRUE,A1:A2,Missing!A1),B1:B2,INDIRECT("C1"))',
      "XLOOKUP(1,IF(TRUE,A1:A2,Missing!A1),B1:B2,99+0*LEN(SPARKLINE({1,2})))",
    ];
    assertAggregatesAgree(calls);
    assert.deepEqual(
      answers(calls.map((call) => `=PRODUCT(${call})`)),
      calls.map(() => "#REF!"),
    );
  });

  it("reads an array of lookup values failing so as the call alone does", () => {
    const call = "XLOOKUP({1;2},IF(TRUE,A1:A2,Missing!A1),B1:B2)";
    assert.deepEqual(answers([`=INDEX(${call},2)`, `=ROWS(${call})`, `=COUNTA(${call})`]), ["#REF!", "#REF!", "#REF!"]);
  });
});

describe("a pick over handed arguments", () => {
  it("keeps a reference picked beside an unused branch naming a missing sheet", () => {
    const grid = calculated([
      [1, 10, null],
      ["=ROW(XLOOKUP(1,A1,IF(TRUE,B1,Missing!A1:A2),99))", "=ISREF(XLOOKUP(1,A1,IF(TRUE,B1,Missing!A1:A2),99))", null],
      ["=COUNTBLANK(XLOOKUP(1,A1,IF(TRUE,C1,Missing!A1),99))", "=COUNTA(XLOOKUP(1,A1,IF(TRUE,C1,Missing!A1),99))", "=XLOOKUP(1,A1,IF(TRUE,C1,Missing!A1),99)"],
    ]);
    assert.deepEqual(grid.slice(1), [
      [1, true, null],
      [1, 0, 0],
    ]);
  });

  it("lays out competing spills in the order the call alone reads its arguments", () => {
    const spills = (formula: string): CellValue[][] =>
      calculated([
        [formula, null, "=SEQUENCE(2)", 40],
        [null, "=SEQUENCE(1,2,10)", null, null],
      ]);
    const call = "XLOOKUP(IFNA(B2,0),IFERROR(C1,0),D1,99,1)";
    const expected = [
      [99, null, "#SPILL!", 40],
      [null, 10, 11, null],
    ];
    assert.deepEqual(spills(`=${call}`), expected);
    assert.deepEqual(spills(`=SUM(${call})`), expected);
  });

  it("decides a choice once whether the pick holds or the call is then evaluated", () => {
    const definition = functionRegistry.get("SPARKLINE");
    assert.ok(definition);
    const calls: number[] = [];
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
    const callsFor = (formula: string): number => {
      calls.length = 0;
      answers([formula]);
      return calls.length;
    };
    try {
      ["IF(LEN(SPARKLINE({1,2}))=0,A4,A1)", "IFNA(IF(LEN(SPARKLINE({1,2}))=0,A4),0)", "IF(LEN(SPARKLINE({1,2}))=0,A1:A2,A1)"].forEach((array) => {
        const call = `XLOOKUP(1,${array},B1,99)`;
        assert.equal(callsFor(`=SUM(${call})`), callsFor(`=${call}`), call);
      });
    } finally {
      functionRegistry.register(definition);
    }
  });
});
