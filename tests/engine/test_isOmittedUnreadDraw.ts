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
    ["ISOMITTED(OFFSET(A1,MAKEARRAY(1,1,RANDBETWEEN),0))", 0, false],
    ["ISOMITTED(A1:IF(RAND()>0,A2,A3))", 0, false],
    ["ISOMITTED(IF(RAND()>0,A2,A3):A5)", 0, false],
    ["LAMBDA(x,y,ISOMITTED(OFFSET(x,RAND(),0)))(A1,)", 0, false],
    // A call that is not ISOMITTED as written keeps its draw: a longer name, or a space before the bracket.
    ["ISERROR(税ISOMITTED(OFFSET(A1,RAND(),0)))", 1, true],
    ["ISERROR(1ISOMITTED(OFFSET(A1,RAND(),0)))", 1, true],
    ["ISERROR(ISOMITTED (OFFSET(A1,RAND(),0)))", 1, true],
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

describe("ISOMITTED's argument is text, never read", () => {
  it("answers as on main for a missing sheet and beside an earlier error", () => {
    assert.equal(answer('=ISOMITTED(INDIRECT("Missing!A1"))'), false);
    assert.deepEqual(answer('=SUM(1/0,ISOMITTED(INDIRECT("Missing!A1")))'), answer("=1/0"));
  });

  it("names its own cell without a circular read, as a written reference there does (the formula is in A13)", () => {
    ["ISOMITTED(A13)", "ISOMITTED(A1:A13)", "ISOMITTED(A1:INDEX(A1:A5,A13))", "ISOMITTED(OFFSET(A1,A13,0))"].forEach((formula) =>
      assert.equal(answer(`=${formula}`), false, formula),
    );
  });
});
