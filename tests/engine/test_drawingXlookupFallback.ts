// A cell whose XLOOKUP surely finds its value leaves a drawing one-cell OFFSET written as its if_not_found undrawn;
// every other formula draws as on main (6f6a9b91), whose answers and draw counts the rows below record.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";
import { withUnreadFallbacksAsBase } from "../../src/engine/drawingFallback.ts";
import { closingBracket } from "../../src/engine/referenceCalls.ts";

const DRAWS = 4;
const SEPARATOR = "|";
const BLANK_FALLBACK = "OFFSET(A11,RAND()*0,0)";

/** The first draws of a cell's calculation, in order. */
const draws = (): number[] =>
  String(answer(`=${Array.from({ length: DRAWS }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`))
    .split(SEPARATOR)
    .map(Number);

/** How many draws `formula` takes before a RAND() written after it. */
function drawsBefore(formula: string): number {
  const last = String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
    .split(SEPARATOR)
    .at(-1);
  return draws().indexOf(Number(last));
}

const xlookup = (value: string, fallback: string): string => `XLOOKUP(${value},A1:A2,A1:A2,${fallback})`;

describe("draws taken before a later draw", () => {
  const cases: readonly (readonly [string, number])[] = [
    [xlookup("1", "OFFSET(A1,RAND(),0)"), 0],
    [xlookup("A1", BLANK_FALLBACK), 0],
    [xlookup('"a"', "OFFSET(A1,RANDBETWEEN(0,1),0)"), 1],
    ["XLOOKUP(11,A1:A2,B1:B2,OFFSET(A1,RAND(),0))", 0],
    [`-${xlookup("1", "OFFSET(A1,RAND(),0)")}`, 0],
    [`${xlookup("1", "OFFSET(A1,RAND(),0)")}+${xlookup("2", "OFFSET(A1,RAND(),0)")}`, 1],
    [xlookup("99", "OFFSET(A1,RAND(),0)"), 1],
    // Every shape below keeps main's reading ahead, so its draw is taken on a hit too.
    [`IF(TRUE,${xlookup("1", BLANK_FALLBACK)})`, 1],
    [`ABS(${xlookup("1", "OFFSET(A1,RAND(),0)")})`, 1],
    [xlookup("A1:A2", BLANK_FALLBACK), 1],
    [xlookup("A3:A4", BLANK_FALLBACK), 1],
    [xlookup("ABS(1)", BLANK_FALLBACK), 1],
    [xlookup("(1)", BLANK_FALLBACK), 1],
    [xlookup("1", "OFFSET(A1,OFFSET(A1,RAND(),0),0)"), 1],
    [xlookup("1", 'OFFSET(INDIRECT("A1"),RAND(),0)'), 1],
    [xlookup("1", "OFFSET(A1,RAND(),0,1,1)"), 1],
    ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RANDBETWEEN(0,1),0),0,1)", 1],
    ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0),RAND()*0)", 2],
  ];
  cases.forEach(([formula, count]) => {
    it(`${formula} takes ${count}`, () => assert.equal(drawsBefore(formula), count));
  });
});

describe("answers as on main", () => {
  it("a blank fallback cell", () => {
    expectAnswers([
      [`=${xlookup("99", BLANK_FALLBACK)}`, 0],
      [`=${xlookup("99", BLANK_FALLBACK)}&"x"`, "x"],
      [`=ISBLANK(${xlookup("99", BLANK_FALLBACK)})`, true],
      [`=IF(TRUE,${xlookup("99", BLANK_FALLBACK)})&"x"`, "0x"],
      [`=${xlookup("99", BLANK_FALLBACK)}&IF(TRUE,"x")`, "0x"],
      [`=ISBLANK(IF(TRUE,${xlookup("99", BLANK_FALLBACK)}))`, false],
    ]);
  });

  it("a found value, a fallback value, an offset off the grid and a circular displacement", () => {
    expectAnswers([
      [`=${xlookup("1", BLANK_FALLBACK)}`, 1],
      [`=${xlookup("1", "OFFSET(A1,RAND()*0+A13,0)")}`, "#REF!"],
      [`=${xlookup("99", "OFFSET(A1,RAND()*0+1,1)")}`, 12],
      [`=${xlookup("99", "OFFSET(E8,RAND()*0,0)")}`, 75],
      [`=${xlookup("99", "OFFSET(A1,RAND()*0,-1)")}`, "#REF!"],
      ["=XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0),RAND()*0)", 1],
    ]);
  });

  it("a fallback used as a reference", () => {
    expectAnswers([
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,3)))", 3],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RANDBETWEEN(2,2),0)))", 3],
      ['=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDIRECT("A"&RANDBETWEEN(3,3))))', 3],
      ["=SUM(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1:A3,RANDBETWEEN(0,0),0)))", 33],
      ["=XLOOKUP(A1:XFD1,{1},{1},OFFSET(A1,RAND()*0,0))", 1],
    ]);
  });
});

describe("withUnreadFallbacksAsBase", () => {
  const finding = { closeOf: closingBracket, finds: (): boolean => true };
  const rewritten = (formula: string): string => withUnreadFallbacksAsBase(formula, finding);

  it("writes the base of an unread drawing fallback", () => {
    assert.equal(rewritten('XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))&"|"&RAND()'), 'XLOOKUP(1,A1:A2,A1:A2,A1)&"|"&RAND()');
    assert.equal(rewritten('XLOOKUP("a",A1:A2,B1:B2, OFFSET(Sheet2!B2, 0, RANDBETWEEN(1,2)*3))'), 'XLOOKUP("a",A1:A2,B1:B2,Sheet2!B2)');
    assert.equal(rewritten("-XLOOKUP(TRUE,A:A,B:B,OFFSET($A$1,1E1*RAND(),.5))"), "-XLOOKUP(TRUE,A:A,B:B,$A$1)");
  });

  it("leaves every other shape as written", () => {
    [
      "",
      "XLOOKUP(",
      "XLOOKUP(1,A1:A2,A1:A2)",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,0,0))",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),))",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND()+E8,0))",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0,1,1))",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1:A2,RAND(),0))",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)+0)",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0),0)",
      "XLOOKUP(A1:A2,A1:A2,A1:A2,OFFSET(A1,RAND(),0))",
      "XLOOKUP(N(1),A1:A2,A1:A2,OFFSET(A1,RAND(),0))",
      "XLOOKUP(1,{1;2},A1:A2,OFFSET(A1,RAND(),0))",
      "ABS(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))",
      "IF(TRUE,XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))",
      "LET(a,1,XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))",
      "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)):A3",
      '"XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))"',
    ].forEach((formula) => assert.equal(rewritten(formula), formula, formula));
  });

  it("leaves a fallback whose lookup does not surely find its value", () => {
    const missing = { closeOf: closingBracket, finds: (): boolean => false };
    const formula = "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))";
    assert.equal(withUnreadFallbacksAsBase(formula, missing), formula);
  });
});
