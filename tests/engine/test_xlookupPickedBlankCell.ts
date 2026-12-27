// XLOOKUP under an aggregate searches the empty cell an IFNA or IFERROR names (`IFNA(A4,0)` with A4 empty), as the
// call alone does, where it searched the catcher's value (#667).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { valueBelow, valuesOn } from "./formulaAnswers.ts";

// A1:A3 = 1, 2, 3 with B1:B3 = 10, 20, 30; A4 empty beside B4 = 40. The formula is written in A5.
const ROWS: StoredCellValue[][] = [
  [1, 10],
  [2, 20],
  [3, 30],
  ["", 40],
];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** The call alone and under SUM, each as answered in A5. */
const aloneAndSummed = (call: string): [CellValue, CellValue] => [shown(valueBelow(ROWS, `=${call}`)), shown(valueBelow(ROWS, `=SUM(${call})`))];

// Calls naming the empty cell A4 through their text alone: a blank sorts after every value, so match mode 1 finds it
// and -1 does not.
const BLANK_NAMING = ["IFNA(A4,0)", "IFERROR(A4,0)", "IFERROR(A4,A1)", "IFNA((A4),0)", "IFNA(C9,0)", "IFNA(IF(TRUE,A4),0)", "IFNA(IFNA(A4,1),0)"];

/** How many times `name` is called while `formula` is calculated below `rows`. */
function callsBelow(rows: StoredCellValue[][], name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    valueBelow(rows, formula);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.length;
}

describe("XLOOKUP's picker under an aggregate", () => {
  it("searches the empty cell a call names, as the call alone does (the issue's row first)", () => {
    BLANK_NAMING.forEach((array) => {
      assert.deepEqual(aloneAndSummed(`XLOOKUP(1,${array},B4,99,1)`), [40, 40], array);
      assert.deepEqual(aloneAndSummed(`XLOOKUP(1,${array},B4,99,-1)`), [99, 99], array);
    });
  });

  // A blank lookup value matches a blank cell, and a written one its value: the two are handed on together or not at all.
  it("searches a lookup value naming an empty cell beside a lookup array searched as a reference", () => {
    [
      "XLOOKUP(IFNA(A4,0),IFNA(A4,0),B4,99,0)",
      "XLOOKUP(IFNA(A4,0),A4,B4,99,0)",
      "XLOOKUP(IFNA(A4,0),A1:A4,B1:B4,99,0)",
      "XLOOKUP(IFNA(A4,0),A1:A4,B1:B4,99,2)",
      "XLOOKUP(A4,IFNA(A4,0),B4,99,0)",
      "XLOOKUP(IF(TRUE,A4),IFNA(A4,0),B4,99,0)",
      "XLOOKUP(IFNA(A4,0),IF(TRUE,A4),B4,99,0)",
      "XLOOKUP(IFNA(A4,0),IFNA(OFFSET(A1,3,0),0),B4,99,0)",
    ].forEach((call) => assert.deepEqual(aloneAndSummed(call), [40, 40], call));
  });

  // An array newly read as its empty cell is read so only beside a lookup value this reading settles.
  it("reads a lookup value wrapped in a literal choice or a catcher beside such an array, alike alone and summed", () => {
    ["IF(TRUE,IFNA(A4,0))", "IFNA(A4,#N/A)", "IFNA(A4,Sheet9!A1)", "CHOOSE(1,IFERROR(A4,1))"].forEach((value) =>
      ["0", "-1", "2"].forEach((mode) => assert.deepEqual(aloneAndSummed(`XLOOKUP(${value},IFNA(C9,0),B4,99,${mode})`), [40, 40], `${value} ${mode}`)),
    );
  });

  // A calculated lookup value is not read ahead: both stay written, and the aggregate answers as origin/main does (#784).
  it("declines the array beside a lookup value it cannot settle", () => {
    ["IF(A1=1,A4)", "1+0"].forEach((value) => assert.deepEqual(aloneAndSummed(`XLOOKUP(${value},IFNA(C9,0),B4,99,1)`), [40, 99], value));
  });

  // A catcher around a cell holding an error answers its fallback, which may be blank: such a lookup value is not
  // settled, so the array beside it stays written and the aggregate answers as the call alone and origin/main do.
  it("declines the array beside a catcher whose first cell holds an error", () => {
    const sheets = [
      {
        name: "S",
        data: [
          [{ v: 1 }, { v: 10 }],
          [{ v: 2 }, { v: 20 }],
          [{ v: "=NA()" }, { v: 30 }],
          [{}, { v: 40 }],
        ],
      },
      { name: "T", data: [[{ v: 5 }]] },
    ];
    ["IFNA(S!A3,S!A4)", "IFERROR(S!A3,S!A4)", "IF(TRUE,IFNA(S!A3,S!A4))"].forEach((value) =>
      ["0", "-1", "2"].forEach((mode) => {
        const call = `XLOOKUP(${value},IFNA(T!A4,0),S!B4,99,${mode})`;
        assert.deepEqual(valuesOn(sheets, [`=${call}`, `=SUM(${call})`]).map(shown), [40, 40], call);
      }),
    );
  });

  it("answers alike alone and summed where the call answers a filled cell, a range or a missing sheet", () => {
    [
      ["XLOOKUP(2,IF(TRUE,A1:A3),B1:B3,99)", 20],
      ["XLOOKUP(3,CHOOSE(1,A1:A3),B1:B3,99)", 30],
      ["XLOOKUP(1,IFNA(Sheet9!A4,0),B4,99,1)", "#REF!"],
      ["XLOOKUP(1,IFNA(A1:A4,0),B4,99,1)", "#VALUE!"],
      ["XLOOKUP(1,IFNA(A3,0),B4,99,1)", 99],
      ["XLOOKUP(LEN(1)*0+1,IFNA(A4,0),B4,,-1)", "#N/A"],
    ].forEach(([call, expected]) => assert.deepEqual(aloneAndSummed(String(call)), [expected, expected], String(call)));
  });
});

describe("XLOOKUP's picker under an aggregate, missing without a fallback", () => {
  // The handed-on blank misses a column holding 0 that the catcher's value matched; the miss is left to the whole call,
  // which costs what any miss without a fallback costs on main.
  it("answers a miss without a fallback as #N/A alike alone and summed, at any such miss's cost", () => {
    const zeroFirst: StoredCellValue[][] = [
      [0, 10],
      [2, 20],
      [3, 30],
      ["", 40],
    ];
    ["IFNA(A4,0)", "IFERROR(A4,0)"].forEach((value) =>
      ["0", "1"].forEach((mode) => {
        const call = `XLOOKUP(${value},A1:A3,B1:B3,,${mode}+0*LEN(SPARKLINE({1,2})))`;
        const answers = [valueBelow(zeroFirst, `=${call}`), valueBelow(zeroFirst, `=SUM(${call})`)].map(shown);
        assert.deepEqual(answers, ["#N/A", "#N/A"], call);
        const plainMiss = call.replace(value, "7");
        assert.equal(callsBelow(zeroFirst, "SPARKLINE", `=SUM(${call})`), callsBelow(zeroFirst, "SPARKLINE", `=SUM(${plainMiss})`), call);
      }),
    );
  });

  // Without a fallback the declined pair's provisional miss is left to the whole call, which finds 40.
  it("leaves a declined pair's miss without a fallback to the whole call", () => {
    ["XLOOKUP(1+0,IFNA(A4,0),B4,,1)", "XLOOKUP(IF(A1=1,A4),A4,B4)", "XLOOKUP(1,IF(A1=1,A4),B4,,1)"].forEach((call) =>
      assert.deepEqual(aloneAndSummed(call), [40, 40], call),
    );
  });
});
