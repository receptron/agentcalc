// ISOMITTED reads its argument's text alone, so a reference call inside it is never resolved ahead: a draw there is
// not taken, and the draws after it are those main took without it. Answers are as on main (6512a059).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer } from "./passedReferenceSheet.ts";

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

describe("a reference call inside ISOMITTED draws nothing", () => {
  const cases: readonly (readonly [string, number, unknown])[] = [
    ["ISOMITTED(OFFSET(A1,RAND(),0))", 0, false],
    ['ISOMITTED(INDIRECT("A"&RANDBETWEEN(1,2)))', 0, false],
    ["ISOMITTED(A1:INDEX(A1:A12,RANDBETWEEN(3,3)))", 0, false],
    ["ISOMITTED(A1:OFFSET(A1,RAND(),0))", 0, false],
    ["ISOMITTED(OFFSET(A1,RAND(),0):A3)", 0, false],
    ["ISOMITTED(Sheet2!A1:OFFSET(Sheet2!A1,RAND(),0))", 0, false],
    ["ISOMITTED(TRIMRANGE(OFFSET(A1:A3,RAND(),0)))", 0, false],
    ["ISOMITTED(ANCHORARRAY(OFFSET(A1,RAND(),0)))", 0, false],
    ["ISOMITTED(SUM(OFFSET(A1,RAND(),0)))", 0, false],
    ["ISOMITTED((OFFSET(A1,RAND(),0)))", 0, false],
    ["isomitted(offset(a1,rand(),0))", 0, false],
    ["ABS(ISOMITTED(OFFSET(A1,RAND(),0)))", 0, 0],
    ["ISREF(ISOMITTED(OFFSET(A1,RAND(),0)))", 0, false],
    ["SUM(ISOMITTED(OFFSET(A1,RAND(),0)),1)", 0, 1],
    ["LAMBDA(x,ISOMITTED(OFFSET(A1,RAND(),0)))(1)", 0, false],
    ["MAP({1,2},LAMBDA(v,ISOMITTED(OFFSET(A1,RAND(),0))))", 0, false],
    // A reference call beside ISOMITTED is resolved ahead as before.
    ["ISOMITTED(OFFSET(A1,RAND(),0))&OFFSET(A1,RAND()*0,0)", 1, "FALSE1"],
    ["SUM(OFFSET(A1,RAND(),0))+ISOMITTED(1)", 1, 1],
    ["ISOMITTED(1)+OFFSET(A1,RAND()*0+1,0)", 1, 11],
    ["ISOMITTED(OFFSET(A1,1,0))", 0, false],
    ['ISOMITTED(INDIRECT("ZZZ"))', 0, false],
  ];
  cases.forEach(([formula, count, expected]) => {
    it(`${formula} takes ${count} and answers ${String(expected)}`, () => {
      assert.equal(drawsBefore(formula), count);
      assert.deepEqual(answer(`=${formula}`), expected);
    });
  });
});
