// A choosing call as TREND's one new x is decided once: its table reading is its value where both readings agree.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { namesNoBinding, writesOneValue } from "../../src/engine/functions/tableCellAsValue.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** Numbers in A, text in B, logicals in C, blanks in D; the formula in A5. */
const DATA = [
  [{ v: 1 }, { v: "5" }, { v: true }, { v: "" }],
  [{ v: 2 }, { v: " 7 " }, { v: false }, { v: "" }],
  [{ v: 4 }, { v: 3 }, { v: "" }, { v: "" }],
  [{ v: "" }, { v: "" }, { v: "" }, { v: "" }],
];
const FORMULA_ROW = DATA.length;
const SEPARATOR = "|";

/** What `formula` answers in A5. */
function answer(formula: string): CellValue {
  const data = [...DATA.map((row) => [...row]), [{ v: formula }]];
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[FORMULA_ROW]?.[0] ?? null;
}

/** How many draws `formula` takes before a RAND() written after it. */
function drawsBefore(formula: string): number {
  const draws = String(answer(`=RAND()&"${SEPARATOR}"&RAND()&"${SEPARATOR}"&RAND()`)).split(SEPARATOR);
  return draws.indexOf(
    String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
      .split(SEPARATOR)
      .at(-1) ?? "",
  );
}

const KNOWN = "{1;2;3},{2;4;6}";

describe("TREND's chosen new x is decided once", () => {
  const cases: readonly (readonly [string, CellValue])[] = [
    ["IF(RAND()<2,5,6)", 2.5],
    ["IFS(RAND()<2,5)", 2.5],
    ["IFERROR(1/0*RAND(),4)", 2],
    ["IFNA(RAND()*0+5,1)", 2.5],
    ["SWITCH(RANDBETWEEN(1,1),1,7,8)", 3.5],
    ["CHOOSE(RANDBETWEEN(1,1),5,6)", 2.5],
    ["IF(RAND()<2,A3,6)", 2],
    ['IF(RAND()<2,"5",6)', 2.5],
    ["IF(RAND()<2,TRUE,6)", 0.5],
    ["IF(RAND()<2,,6)", 0],
  ];
  cases.forEach(([newX, expected]) => {
    it(`TREND(${KNOWN},${newX}) draws once and answers ${String(expected)}`, () => {
      assert.equal(drawsBefore(`TREND(${KNOWN},${newX})`), 1);
      assert.equal(answer(`=TREND(${KNOWN},${newX})`), expected);
    });
  });
});

describe("TREND's chosen new x read by its own rules where its table cell is not its value", () => {
  const cases: readonly (readonly [string, CellValue])[] = [
    ["IF(TRUE,B1)", 2.5],
    ["IF(TRUE,C1)", "#VALUE!"],
    ["IF(TRUE,D1)", "#VALUE!"],
    ['IF(TRUE,{"5"})', "#VALUE!"],
    ["IF(TRUE,{TRUE})", "#VALUE!"],
    ["LET(x,,x)", "#VALUE!"],
    ["IF(TRUE,LET(x,,x))", "#VALUE!"],
    ['IF(TRUE,"5")', 2.5],
    ['IF(TRUE," 7 ")', 3.5],
  ];
  cases.forEach(([newX, expected]) => {
    it(`TREND(${KNOWN},${newX}) answers ${String(expected)} as on main`, () => {
      assert.equal(answer(`=TREND(${KNOWN},${newX})`), expected);
    });
  });
});

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);

describe("namesNoBinding", () => {
  it("is true for references and calls of built-ins that bind no name", () => {
    ["5", "A1", "Sheet2!A1:B2", "IF(RAND()<2,A1,6)", "CHOOSE(1,SUM(A1:A3),2)", "IFERROR(1/0,4)"].forEach((arg) =>
      assert.equal(namesNoBinding(arg, isBuiltIn), true, arg),
    );
  });

  it("is false for a bare name, a binding call, or a call of no built-in", () => {
    ["x", "IF(TRUE,x)", "LET(x,,x)", "LAMBDA(t,t)(5)", "LAMBDA.OMITTED()", "f(1)", "MAKEARRAY(1,1,RAND)"].forEach((arg) =>
      assert.equal(namesNoBinding(arg, isBuiltIn), false, arg),
    );
  });
});

describe("writesOneValue", () => {
  it("is true for literals and the allowlisted choosing calls", () => {
    ['IF(RAND()<2,"5",6)', "IF(TRUE,TRUE)", 'CHOOSE(1,"a",2)', 'IFERROR(1/0,"x")', '"{"'].forEach((arg) => assert.equal(writesOneValue(arg), true, arg));
  });

  it("is false for an array constant, a reference, or another call", () => {
    ['IF(TRUE,{"5"})', "IF(TRUE,B1)", "IF(TRUE,LET(x,,x))", 'SWITCH(1,1,"5")', 'IF(TRUE,T("5"))'].forEach((arg) =>
      assert.equal(writesOneValue(arg), false, arg),
    );
  });
});
