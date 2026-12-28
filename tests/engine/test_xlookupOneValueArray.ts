// XLOOKUP and XMATCH search a lookup array that is one value and no reference (`1`, `A1+0`, `SUM(A1)`, `IF(A1=1,2)`) as
// one cell holding that value, as they search `{1}`. MATCH, VLOOKUP and HLOOKUP keep Excel's recorded answer for such a value.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A3 hold 1, 2, 3 and A4 is blank; B1:B4 hold 10, 20, 30, 40.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
  [{ v: 3 }, { v: 30 }],
  [{ v: null }, { v: 40 }],
];

/** What each formula answers, one per row below the stored rows of sheet S. */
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

/** `call` with its one-value lookup array written as the array constant of its value. */
const asArrayConstant = (call: string, lookupArray: string, value: string): string => call.replace(`,${lookupArray},`, `,{${value}},`);

describe("a one-value lookup array searched by XLOOKUP and XMATCH", () => {
  it("is searched as one cell holding its value, alone and under SUM", () => {
    const calls = ["XLOOKUP(1,1,B4,99)", "XLOOKUP(1,A1+0,B4,99)", "XLOOKUP(1,SUM(A1),B4,99)", "XLOOKUP(2,A2*1,B4,99)"];
    assert.deepEqual(answersOnS(calls.flatMap((call) => [`=${call}`, `=SUM(${call})`])), [40, 40, 40, 40, 40, 40, 40, 40]);
    assert.deepEqual(answersOnS(["=XMATCH(1,1)", "=XMATCH(1,A1+0)", "=XMATCH(5,1)", "=XLOOKUP(5,1,B4,99)"]), [1, 1, "#N/A", 99]);
  });

  it("is searched as one cell where a choice or catcher answers the value, alone and under SUM", () => {
    const calls = ["IF(A1=1,2)", "IF(TRUE,2)", "CHOOSE(1,2)", "IFS(TRUE,2)", "SWITCH(1,1,2)", "IFERROR(1/0,2)", "IFNA(NA(),2)"].flatMap((choice) => [
      `XLOOKUP(2,${choice},B4,99)`,
      `XMATCH(2,${choice})`,
    ]);
    const answers = answersOnS(calls.flatMap((call) => [`=${call}`, `=SUM(${call})`]));
    assert.deepEqual(
      answers,
      calls.flatMap((call) => (call.startsWith("XLOOKUP") ? [40, 40] : [1, 1])),
    );
    assert.deepEqual(answersOnS(["=XLOOKUP(2,IF(A1=2,2),B4,99)", "=XLOOKUP(FALSE,IF(A1=2,2),B4,99)", "=XMATCH(3,CHOOSE(1,2))"]), [99, 40, "#N/A"]);
  });

  it("answers as the array constant of its value does, in every match mode and whatever reads the answer", () => {
    const forms = ["1", "A1+0", "SUM(A1)", "TRUE", '"1"', "-1", "IF(A1=1,2)", "CHOOSE(1,TRUE)", 'IFERROR(1/0,"1")', "SWITCH(1,1,-1)"].flatMap((lookupArray) =>
      ["0", "1", "-1"].flatMap((mode) =>
        ["B4", "A4", "A1:B2", "B3:B4", "{5}", "{1,10;2,20}"].map((ret) => ({ lookupArray, call: `XLOOKUP(2,${lookupArray},${ret},99,${mode})` })),
      ),
    );
    const value = (lookupArray: string): string => answersOnS([`=${lookupArray}`]).map((v) => JSON.stringify(v))[0] ?? "";
    forms.forEach(({ lookupArray, call }) => {
      const constant = asArrayConstant(call, lookupArray, value(lookupArray));
      const readers = (text: string): string[] => [`=${text}`, `=SUM(${text})`, `=ISREF(${text})`, `=COUNTA(${text})`, `=ROWS(${text})`];
      assert.deepEqual(answersOnS(readers(call)), answersOnS(readers(constant)), call);
    });
  });

  it("still answers a one-value lookup array's error", () => {
    assert.deepEqual(answersOnS(["=XLOOKUP(1,1/0,B4,99)", "=XLOOKUP(1,NA(),B4,99)", "=XMATCH(1,1/0)", "=SUM(XLOOKUP(1,NA(),B4,99))"]), [
      "#DIV/0!",
      "#N/A",
      "#DIV/0!",
      "#N/A",
    ]);
  });

  it("searches a lookup array left out as before, and an empty text written in its place as one cell", () => {
    const formulas = ['=XLOOKUP("",,B4,99)', '=XMATCH("",)', "=XLOOKUP(1,,B4,99,1)", '=XLOOKUP("","",B4,99)', '=XMATCH("","")'];
    assert.deepEqual(answersOnS(formulas), [99, "#N/A", 99, 40, 1]);
  });

  it("searches a union of references as before", () => {
    assert.deepEqual(answersOnS(["=XMATCH(1,(A1,A2),1)", "=XMATCH(1,(A1,A2))", "=XLOOKUP(1,(A1,A2),B4,99,1)"]), ["#N/A", "#N/A", "#VALUE!"]);
  });

  it("calculates the lookup array once, alone and under SUM, on a match and on a miss, and leaves the fallback uncalculated on a match", () => {
    ["XLOOKUP(1,RAND()*0+1,B4,RAND())", "XMATCH(1,RAND()*0+1)", "XLOOKUP(1,RAND()+5,B4)", "XLOOKUP(1,IF(A1=1,RAND()*0+1),B4,RAND())"].forEach((call) => {
      assert.equal(callsOf("RAND", `=${call}`), 1, call);
      assert.equal(callsOf("RAND", `=SUM(${call})`), 1, call);
    });
  });
});

describe("a value written in place of MATCH's, VLOOKUP's and HLOOKUP's table", () => {
  it("keeps Excel's recorded answer: #N/A for a number or logical value, #VALUE! for text", () => {
    const formulas = ["=MATCH(1,1,0)", "=MATCH(1,A1+0,0)", "=VLOOKUP(1,1,1,FALSE)", "=HLOOKUP(1,1,1,FALSE)", '=MATCH("c3","c3",0)'];
    assert.deepEqual(answersOnS(formulas), ["#N/A", "#N/A", "#N/A", "#N/A", "#VALUE!"]);
  });
});
