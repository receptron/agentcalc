// XLOOKUP answers a return array that is one value and no reference (`5`, `SUM(B1)`, `IF(A1=1,5)`) as one cell
// holding that value, as it answers `{5}`, where the evaluator read that value ahead and kept it; anything else answers
// #N/A as before, so nothing is calculated again.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";

// A1:A3 hold 1, 2, 3 and A4 is blank; B1:B4 hold 10, 20, 30, 40.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
  [{ v: 3 }, { v: 30 }],
  [{ v: null }, { v: 40 }],
];

// exp(-720) is a subnormal double, which the evaluator writes as (0-m) when it settles a draw answering its negative.
const SUBNORMAL_EXPONENT = -720;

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

/** A value as a formula writes it in an array constant. */
const written = (value: CellValue): string => (typeof value === "string" && !value.startsWith("#") ? JSON.stringify(value) : String(value).toUpperCase());

describe("a one-value return array XLOOKUP answers from", () => {
  it("answers its value, alone and under SUM", () => {
    const formulas = ["=XLOOKUP(1,A1,5)", "=XLOOKUP(1,A1,5+0)", "=XLOOKUP(1,A1,SUM(B1))", "=SUM(XLOOKUP(1,A1,5))", "=XLOOKUP(1,{1},1)", "=XLOOKUP(1,1,7)"];
    assert.deepEqual(answersOnS(formulas), [5, 5, 10, 5, 1, 7]);
  });

  it("answers the value a choice, catcher or LET decides", () => {
    const formulas = ["=XLOOKUP(1,A1,IF(A1=1,5))", "=XLOOKUP(1,A1,IF(A1=2,5))", "=XLOOKUP(1,A1,CHOOSE(1,5,6))", "=XLOOKUP(1,A1,IFNA(5,0))"];
    assert.deepEqual(answersOnS([...formulas, "=XLOOKUP(1,A1,IFS(TRUE,7))", "=XLOOKUP(1,A1,LET(x,5,x))"]), [5, false, 5, 5, 7, 5]);
  });

  it("answers as the array constant of its value does, in every match mode and whatever reads the answer", () => {
    const returnArrays = ["5", "SUM(B1)", '"t"', '""', "TRUE", "A4+0", "IF(A1=1,5)", "CHOOSE(2,5,6)", "IFERROR(1/0,9)", 'B1&""'];
    const readers = (text: string): string[] => [`=${text}`, `=SUM(${text})`, `=COUNTA(${text})`, `=ISBLANK(${text})`, `=ISREF(${text})`, `=TYPE(${text})`];
    returnArrays.forEach((returnArray) => {
      const constant = `{${written(answersOnS([`=${returnArray}`])[0] ?? null)}}`;
      ["", ",,0", ",,1", ",,-1"].forEach((mode) => {
        const call = (ret: string): string => `XLOOKUP(2,A2,${ret}${mode})`;
        assert.deepEqual(answersOnS(readers(call(returnArray))), answersOnS(readers(call(constant))), call(returnArray));
      });
    });
  });

  it("answers its error, and #N/A for a return array left out", () => {
    assert.deepEqual(answersOnS(["=XLOOKUP(1,A1,1/0)", "=XLOOKUP(1,A1,NA())", "=XLOOKUP(1,A1,)"]), ["#DIV/0!", "#N/A", "#N/A"]);
  });

  it("calculates a callback once, and does not calculate a draw its read-ahead left unsettled after the modes", () => {
    ["XLOOKUP(1,A1,SUM(MAP(A1,B1,RANDBETWEEN)))", "COUNTA(XLOOKUP(1,A1,SUM(MAP(A1,B1,RANDBETWEEN))))"].forEach((call) =>
      assert.equal(callsOf("RANDBETWEEN", `=${call}`), 1, call),
    );
    assert.equal(callsOf("ABS", "=XLOOKUP(1,A1,SUM(MAP(A1,LAMBDA(x,ABS(x)))))"), 1);
    // Naming the formula's own sheet S calculates as naming its cell plainly does, answer and draws.
    const [named, plain] = ["S!A1+RAND()", "A1+RAND()"].map((array) => `=XLOOKUP(1,A1,${array},,0*RAND())`);
    assert.deepEqual(answersOnS([named]), answersOnS([plain]));
    assert.equal(callsOf("RAND", named), callsOf("RAND", plain));
    // A range to a computed end beside a qualifier keeps the qualifier path, as on main.
    assert.equal(callsOf("RAND", "=XLOOKUP(1,A1,S!A1+IFERROR(A1:RAND(),5),,0*RAND())"), 1);
    assert.equal(callsOf("NOW", "=XLOOKUP(1,A1,IFERROR(SUM(A1:NOW()),5),,0*RAND())"), 0);
  });

  it("answers as before for a value the evaluator did not keep, calculating nothing again", () => {
    const offsetBranch = "XLOOKUP(1,A1,IF(ABS(1),5,SUM(OFFSET(IF(TRUE,B1),0,0))))";
    assert.deepEqual(answersOnS([`=${offsetBranch}`, "=XLOOKUP(1,A1,IFERROR((B1),5))", "=XLOOKUP(1,A1,IFNA((B1),5))"]), ["#N/A", "#N/A", "#N/A"]);
    const sharedText = ["IFERROR((B1),5)", "IFNA((B1),5)"].flatMap((ret) => [
      `=XLOOKUP(${ret},RANDBETWEEN(10,10),${ret})`,
      `=XLOOKUP(10,RANDBETWEEN(10,10),${ret})`,
    ]);
    assert.deepEqual(answersOnS(sharedText), ["#N/A", "#N/A", "#N/A", "#N/A"]);
    assert.equal(callsOf("ABS", `=${offsetBranch}`), 1);
    ["IFERROR", "IFNA"].forEach((catcher) => assert.equal(callsOf(catcher, `=XLOOKUP(1,A1,${catcher}((B1),5))`), 0, catcher));
  });

  it("calculates a Database call or a chart once, which the evaluator's own read of the return array does not keep", () => {
    ["XLOOKUP(1,A1,DSUM(A1:B2,1,A1:A2))", "XLOOKUP(1,A1,IF(TRUE,DSUM(A1:B2,1,A1:A2)))", "COUNTA(XLOOKUP(1,A1,DSUM(A1:B2,1,A1:A2)))"].forEach((call) =>
      assert.equal(callsOf("DSUM", `=${call}`), 1, call),
    );
    assert.equal(callsOf("SPARKLINE", "=XLOOKUP(1,A1,SPARKLINE(B1:B2))"), 1);
  });

  it("calculates the return array once, alone and under SUM", () => {
    ["XLOOKUP(1,A1,RAND()+5)", "XLOOKUP(1,A1,IF(RAND()<2,5))", "XLOOKUP(1,A1,IFNA(RAND(),0))"].forEach((call) => {
      assert.equal(callsOf("RAND", `=${call}`), 1, call);
      assert.equal(callsOf("RAND", `=SUM(${call})`), 1, call);
    });
  });
});

describe("a one-value return array a draw settled before the call", () => {
  it("answers a draw the evaluator settled before the call as its value, drawn once, whatever the lookup value", () => {
    [
      ["RANDBETWEEN", "RANDBETWEEN(1,1)", 1],
      ["RAND", "IF(RAND()<2,1,2)", 1],
      ["RAND", "IF(RAND()<2,0-EXP(-720),1)", -Math.exp(SUBNORMAL_EXPONENT)],
    ].forEach(([drawn = "", ret = "", value]) => {
      const calls = [`XLOOKUP(1,A1,${ret})`, `XLOOKUP(A1,A1,${ret})`];
      assert.deepEqual(answersOnS(calls.map((call) => `=${call}`)), [value, value], String(ret));
      calls.forEach((call) => assert.equal(callsOf(String(drawn), `=${call}`), 1, call));
    });
  });

  it("does not calculate a workbook function spelled like a number's exponent", () => {
    const calls = { count: 0 };
    const counted: FunctionDefinition = { name: "E", minArgs: 0, maxArgs: 0, handler: () => (calls.count += 1) };
    const [answer] = functionRegistry.withOverlay(new Map([["E", counted]]), () => answersOnS(["=XLOOKUP(1,A1,E(),,0*E())"]));
    assert.deepEqual([answer, calls.count], ["#N/A", 1]);
  });

  it("does not calculate a call a sheet qualifier hides in the return array", () => {
    const formula = "=XLOOKUP(1,A1,'S'!RAND(),,0*RANDBETWEEN(1,1))";
    assert.deepEqual(answersOnS([formula]), ["#N/A"]);
    assert.equal(callsOf("RAND", formula), 0);
  });
});
