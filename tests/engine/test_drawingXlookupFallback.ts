// A one-cell OFFSET that draws, written as the whole if_not_found of an XLOOKUP standing on its own, draws only when
// XLOOKUP reads it: nothing when the lookup finds its value, once in its turn when it does not.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";

const DRAWS = 4;
const SEPARATOR = "|";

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

describe("a drawing if_not_found", () => {
  const cases: readonly (readonly [string, number])[] = [
    ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
    ["XLOOKUP(11,A1:A2,B1:B2,OFFSET(A1,RAND(),0))", 0],
    ["-XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
    ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RANDBETWEEN(0,1),0),0,1)", 0],
    ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 1],
    ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0,1,1))", 1],
    ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND()*0,0),OFFSET(A1,RAND()*0,0))", 1],
    // Under another function the fallback is still read ahead, as on main.
    ["ABS(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))", 1],
    ["ABS(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))", 1],
  ];
  cases.forEach(([formula, count]) => {
    it(`${formula} takes ${count}`, () => assert.equal(drawsBefore(formula), count));
  });
});

// Recorded on main (406f6158); a lookup of a table, as A1:XFD1, holds nothing back.
describe("answers as the reference it names", () => {
  it("a blank cell stays blank", () => {
    expectAnswers([
      ["=XLOOKUP(99,A1:A2,A1:A2,OFFSET(A11,RAND()*0,0))", 0],
      ['=XLOOKUP(99,A1:A2,A1:A2,OFFSET(A11,RAND()*0,0))&"x"', "x"],
      ["=ISBLANK(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A11,RAND()*0,0)))", true],
    ]);
  });

  it("a value and an offset off the grid", () => {
    expectAnswers([
      ["=XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*0+1,1))", 12],
      ["=XLOOKUP(99,A1:A2,A1:A2,OFFSET(E8,RAND()*0,0))", 75],
      ["=XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*0,-1))", "#REF!"],
    ]);
  });

  it("a fallback used as a reference, as on main", () => {
    expectAnswers([
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,3)))", 3],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RANDBETWEEN(2,2),0)))", 3],
      ['=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDIRECT("A"&RANDBETWEEN(3,3))))', 3],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,RANDBETWEEN(3,3))))", 3],
      ["=ROWS(FILTER(A1:A2,A1:A2>99,A1:OFFSET(A1,RANDBETWEEN(2,2),0)))", 3],
      ["=SUM(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1:A3,RANDBETWEEN(0,0),0)))", 33],
      ["=XLOOKUP(A1:XFD1,{1},{1},OFFSET(A1,RAND()*0,0))", 1],
    ]);
  });
});
