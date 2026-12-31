// An aggregate reading XLOOKUP whole picks from the arguments the evaluator hands the call alone, so an empty cell a
// catcher, a choice, a LET or a reference call answers is searched as that cell, under SUM as alone; the handing a pick
// makes is kept for the call's own evaluation directly after it, which takes it rather than handing again.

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
  it("searches the empty cell, as the call alone does, in each match mode", () => {
    const calls = EMPTY_CELL_ARRAYS.flatMap((array) => ["1", "-1", "0", "2", "3"].map((mode) => `XLOOKUP(1,${array},B4,99,${mode})`));
    assertAggregatesAgree(calls);
    assert.deepEqual(answers(["=SUM(XLOOKUP(1,IFNA(A4,0),B4,99,1))", "=SUM(XLOOKUP(1,IF(A1=1,A4),B4,99,-1))"]), [40, 99]);
  });

  it("reads a calculated lookup value naming an empty cell as that blank", () => {
    const calls = ["XLOOKUP(IF(A1=1,A4),IFNA(C9,0),B4,99,1)", "XLOOKUP(IFNA(A4,0),A4,B4,99)", "XLOOKUP(LET(x,A4,x),IF(A1=1,A4),B4,99)"];
    assertAggregatesAgree(calls);
    assert.deepEqual(answers([`=SUM(${calls[0] ?? ""})`]), [40]);
  });

  it("decides a LAMBDA's choice for each value it is called with", () => {
    const call = "MAP(A1:A3,LAMBDA(x,SUM(XLOOKUP(1,IF(x=1,A4,A1),B4,99,0))))";
    assert.deepEqual(answers([`=SUM(${call})`, `=INDEX(${call},1)`, `=INDEX(${call},2)`]), [179, 99, 40]);
  });

  it("reads the call as the reference it picks with a trailing empty argument, as without it", () => {
    ["XLOOKUP(1,IFNA(A4,0),B4,99,1,)", "XLOOKUP(1,IFNA(A4,0),B4,99,1)", "XLOOKUP(1,IFNA(A4,0),B4,99,1,1,)"].forEach((call) => {
      assert.deepEqual(answers([`=${call}`, `=ROW(${call})`, `=ISREF(${call})`]), [40, 4, true], call);
    });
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
});

// SPARKLINE calls, `Q` a choice decided by one: the call alone and under SUM, a lifted lookup value, a return array answering
// a value, a trailing empty argument, a drawing or LAMBDA-bound fallback, one LAMBDA called three times, an unused fallback,
// the call picked outside a LAMBDA and again in it, reference readers, a range of lookup values, two calls alike but for
// their return array, and a mode choice: pinned, as an alike calculation may repeat with its answer unchanged.
const PICKED_COUNTS: readonly (readonly [string, number])[] = [
  ["=XLOOKUP(1,Q,B1,99)", 2],
  ["=SUM(XLOOKUP(1,Q,B1,99))", 2],
  ["=SUM(XLOOKUP(1,IFNA(IF(LEN(SPARKLINE({1,2}))=0,A4),0),B1,99))", 2],
  ["=SUM(XLOOKUP(1,IF(LEN(SPARKLINE({1,2}))=0,A1:A2,A1),B1,99))", 1],
  ["=SUM(XLOOKUP({1;2},Q,B1+0,99,1))", 4],
  ["=SUM(XLOOKUP(1,Q,B1+0,))", 2],
  ["=SUM(XLOOKUP(1,Q,B1,RAND()))", 2],
  ['=SUM(MAP({"cat";"dog"},LAMBDA(x,SUM(XLOOKUP(1,Q,B1+0,LEN(x),1)))))', 4],
  ["=SUM(MAP(A1:A3,LAMBDA(x,SUM(XLOOKUP(1,Q,B1,99,0)))))", 6],
  ["=SUM(XLOOKUP(1,A1,B1,IF(LEN(SPARKLINE({1,2}))=0,A1,A2)))", 0],
  ["=SUM(XLOOKUP(1,Q,B1,99),MAP(A1:A3,LAMBDA(x,SUM(XLOOKUP(1,Q,B1,99)))))", 8],
  ["=ROW(XLOOKUP(1,Q,B1,99))", 4],
  ["=COUNTBLANK(XLOOKUP(1,Q,B1,99))", 4],
  ["=SUM(XLOOKUP(A1:A2,Q,B1,99))", 4],
  ["=SUM(XLOOKUP(1,Q,B1,99,1),XLOOKUP(1,Q,B1+0,99,1))", 4],
  ["=ROW(XLOOKUP(1,A1,B1,99,IF(LEN(SPARKLINE({1,2}))=0,A1,A4)))", 2],
];

/** How often the function named `name` is called while `formula` is calculated below the lookup rows. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answers([formula]);
    return calls.length;
  } finally {
    functionRegistry.register(definition);
  }
}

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
    const laidOut = [null, "#SPILL!", 40];
    ["IFNA(B2,0)", "SEQUENCE(1,1,B2)"].forEach((value) => {
      const call = `XLOOKUP(${value},IFERROR(C1,0),D1,99,1)`;
      [`=${call}`, `=SUM(${call})`].forEach((formula) =>
        assert.deepEqual(
          spills(formula),
          [
            [99, ...laidOut],
            [null, 10, 11, null],
          ],
          formula,
        ),
      );
    });
    assert.deepEqual(spills("=SUM(XLOOKUP(SEQUENCE(2,1,B2),IFERROR(C1,0),D1,99,1))")[0], [198, ...laidOut]);
    // A range of lookup values is lifted, each element read as the same call with a return array no pick reads.
    const byElements = spills("=XLOOKUP(B2:B3,IFERROR(C1,0),D1+0,99,1)");
    ["=XLOOKUP(B2:B3,IFERROR(C1,0),D1,99,1)", "=SUM(XLOOKUP(B2:B3,IFERROR(C1,0),D1,99,1))"].forEach((formula) =>
      assert.deepEqual(spills(formula).slice(0, 1).flat().slice(1), byElements.slice(0, 1).flat().slice(1), formula),
    );
  });
});

describe("a pick's handing kept for the call", () => {
  it("keeps a pick's handing out of a workbook calculated while the call is read", () => {
    const call = "XLOOKUP(1,IF(A1=1,A1,A2),B1,99)";
    const inner = (): CellValue =>
      calculated([
        [2, 10],
        [1, null],
        [null, null],
        [null, null],
        [`=${call}`, null],
      ])[4]?.[0] ?? null;
    // SPARKLINE stands in for a function calculating a workbook of its own, its cell at the same place as the reader.
    const definition = functionRegistry.get("SPARKLINE");
    assert.ok(definition);
    functionRegistry.register({ ...definition, handler: inner });
    try {
      assert.deepEqual(answers([`=SUM(${call},SPARKLINE({1}))`]), [20]);
    } finally {
      functionRegistry.register(definition);
    }
  });

  it("decides a choice as often as counted here, a fallback unused on a hit handed by neither the pick nor the call", () => {
    PICKED_COUNTS.forEach(([formula, expected]) =>
      assert.equal(callsOf("SPARKLINE", formula.replaceAll("Q", "IF(LEN(SPARKLINE({1,2}))=0,A4,A1)")), expected, formula),
    );
  });

  it("draws a choice nested in another call's argument as often as the call alone does", () => {
    const drawn = "IF(RAND()<2,A4,A1)";
    const calls = [
      `XLOOKUP(1,A1,XLOOKUP(1,${drawn},B1),99)`,
      `XLOOKUP(1,XLOOKUP(1,${drawn},B1),B1,99)`,
      `LET(x,XLOOKUP(1,${drawn},B1),x)`,
      `IFNA(XLOOKUP(1,A1,${drawn},99),0)`,
    ];
    calls.forEach((call) => assert.equal(callsOf("RAND", `=SUM(${call})`), callsOf("RAND", `=${call}`), call));
  });

  it("reads a one-cell range of lookup values as a range, lifted, not as its cell", () => {
    const call = "XLOOKUP(A1:A1,A1,A4,99)";
    assert.deepEqual(answers([`=ROW(${call})`, `=ISREF(${call})`, `=COUNTBLANK(${call})`]), ["#VALUE!", false, 0]);
  });
});

describe("an if_not_found reaching a missing sheet", () => {
  it("leaves a missing-sheet fallback a miss picks to the call's own reading, under every reader", () => {
    ["Missing!A1,0,1,", "Missing!A1,0,1", "IF(TRUE,Missing!A1:A2),0,1,", 'INDIRECT("Missing!A1"),0'].forEach((rest) => {
      const call = `XLOOKUP(1,IFNA(A4,0),B4,${rest})`;
      assert.deepEqual(answers([`=${call}`, `=SUM(${call})`, `=ROW(${call})`, `=COUNTA(${call})`]), ["#REF!", "#REF!", "#REF!", 1], call);
      assert.equal(callsOf("RAND", `=IFERROR(COUNTA(${call}),RAND())`), 0, call);
    });
  });

  it("hands a fallback reaching a missing sheet as the call's own evaluation does, under every reader", () => {
    const fallbacks = [
      "IFNA(Missing!A1,0)",
      'INDIRECT("Missing!A1")',
      "IFERROR(Missing!A1,0)",
      "IFNA(Missing!A1:A2,0)",
      "IF(TRUE,INDEX(Missing!A1,1))",
      "Missing!A1",
    ];
    ["A4", "IFNA(A4,0)"].forEach((lookupArray) =>
      fallbacks.forEach((fallback) => {
        const call = `XLOOKUP(1,${lookupArray},B4,${fallback},1)`;
        const [alone, sum, row, isRef] = answers([`=${call}`, `=SUM(${call})`, `=ROW(${call})`, `=ISREF(${call})`]);
        const reference = alone === 40;
        assert.deepEqual([sum, row, isRef], reference ? [40, 4, true] : [alone, alone, false], call);
        assert.deepEqual(answers([`=IFERROR(${call},77)`]), answers([`=SUM(IFERROR(${call},77))`]), call);
        assert.equal(callsOf("RAND", `=SUM(IFERROR(${call},RAND()))`), callsOf("RAND", `=IFERROR(${call},RAND())`), call);
        assert.deepEqual(answers([`=COUNTA(${call})`, `=IFERROR(COUNTA(${call}),RAND())`]), [1, 1], call);
        assert.equal(callsOf("RAND", `=IFERROR(COUNTA(${call}),RAND())`), 0, call);
      }),
    );
  });
});
