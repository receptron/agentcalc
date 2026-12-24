// A whole argument that draws (RANDARRAY, RAND, …) at a table place is calculated once per call, so every reading of
// the call sees the one draw it would see bound by LET; an argument written twice draws as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";

const DRAWING = "RANDARRAY";
const FORMULA_ROW = 3;
// What main draws for one table written as both of XLOOKUP's arrays: each writing stays its own argument.
const WRITTEN_TWICE_DRAWS = 7;
// What main draws for a table XLOOKUP returns from: it reads the array once ahead and again per reading.
const XLOOKUP_DRAWS = 4;

/** What `formula` answers below the table A1:B3 (1, 2 / blank, 4 / 3, 6). */
const answerOf = (formula: string): unknown =>
  cellAt(
    new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: 1 }, { v: 2 }], [{ v: "" }, { v: 4 }], [{ v: 3 }, { v: 6 }], [{ v: formula }]] }).data,
    FORMULA_ROW,
    0,
  );

/** How many times `formula` calls RANDARRAY. */
function drawsIn(formula: string): number {
  const definition = functionRegistry.get(DRAWING);
  assert.ok(definition);
  const calls: string[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(DRAWING), definition.handler(args, context)) });
  try {
    answerOf(formula);
    return calls.length;
  } finally {
    functionRegistry.register(definition);
  }
}

const shapes = [
  "XLOOKUP(1,A1:A3,#)",
  "XLOOKUP(0.5,#,B1:B3,,1)",
  'AVERAGEIF(#,">0.3")',
  'SUMIF(#,">0.3")',
  "SUMIF(A1:A3,1,#)",
  "COUNTIF(#,0)",
  "VLOOKUP(1,#,1,TRUE)",
];
const drawn = ["RANDARRAY(3)", "RANDARRAY(3,2)", "RANDARRAY(3,1,0,1,TRUE)", "1/(RANDARRAY(3)>0.5)", "SEQUENCE(3)*RAND()", "IF(RAND()>0.5,A1:A3,B1:B3)"];

describe("a drawn table argument", () => {
  shapes.forEach((shape) => {
    drawn.forEach((arg) => {
      const direct = `=${shape.replaceAll("#", arg)}&"|"&RAND()`;
      it(`answers ${direct} as its argument bound by LET`, () =>
        assert.equal(answerOf(direct), answerOf(`=LET(t,${arg},${shape.replaceAll("#", "t")})&"|"&RAND()`)));
    });
  });

  [
    "XLOOKUP(1,A1:A3,RANDARRAY(3))",
    "XLOOKUP(0.5,RANDARRAY(3),B1:B3,,1)",
    'AVERAGEIF(RANDARRAY(3),">0.3")',
    'SUMIF(1/(RANDARRAY(3)>0.5),">0.5")',
    "MEDIAN(RANDARRAY(-1))",
  ].forEach((call) => {
    it(`draws once in =${call}`, () => assert.equal(drawsIn(`=${call}`), 1));
  });

  [
    ["XLOOKUP(1,A1:A3,MAP(RANDARRAY(3),LAMBDA(x,x)))", "a callback inside"],
    ["XLOOKUP(1,A1:A3,RANDARRAY(3)+SPARKLINE(A1:A3))", "a chart drawn beside"],
  ].forEach(([call = "", what = ""]) => {
    it(`draws an argument with ${what} as often as before`, () => assert.equal(drawsIn(`=${call}`), XLOOKUP_DRAWS));
  });

  it("draws an argument written twice as often as before", () => assert.equal(drawsIn("=XLOOKUP(0.5,RANDARRAY(3),RANDARRAY(3),,1)"), WRITTEN_TWICE_DRAWS));

  it("answers a drawn error as before", () => assert.equal(answerOf("=MEDIAN(RANDARRAY(-1))"), "#VALUE!"));
});
