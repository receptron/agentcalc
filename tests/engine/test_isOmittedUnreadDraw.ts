// ISOMITTED reads its argument's text alone, so nothing inside it is calculated, chosen or read ahead: a draw there is
// not taken, and the draws after it are those taken without it. Answers are as on main (6512a059) but where noted.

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

describe("nothing inside ISOMITTED draws", () => {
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
    ["ISOMITTED(IF(OFFSET(A1,RAND(),0),(A1,B1),A2))", 0, false],
    ["ISOMITTED(ISOMITTED(OFFSET(A1,RAND(),0)))", 0, false],
    // A call that is not ISOMITTED as written keeps main's draw: a longer name, `$`, or a space before the bracket.
    ["ISERROR(税ISOMITTED(OFFSET(A1,RAND(),0)))", 1, true],
    ["ISERROR(1ISOMITTED(OFFSET(A1,RAND(),0)))", 1, true],
    ["ISERROR(ISOMITTED (OFFSET(A1,RAND(),0)))", 1, true],
    ["ISERROR($ISOMITTED(OFFSET(A1,RAND(),0)))", 1, false],
    // Nothing outside ISOMITTED is read differently: the formula's other choices and draws are main's.
    ['SUM(ISOMITTED(A1:IF(TRUE,A2,A3)),RAND(),INDIRECT("A"&RANDBETWEEN(1,2)))', 2, 1.8268841565586627],
    ["ROWS(FILTER(A1:A2,ISOMITTED(A1:IF(TRUE,A2,A3))+{0;0},A1:INDEX(A1:A12,3)))", 0, 3],
    ["ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,3),0+ISOMITTED(A1:IF(TRUE,A2,A3))))", 0, 3],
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

  it("reads its own cell nowhere, so it is FALSE as a written reference there was (the formula is in A13; main: #REF!)", () => {
    [
      "ISOMITTED(A13)",
      "ISOMITTED(A1:A13)",
      "ISOMITTED(A1:INDEX(A1:A5,A13))",
      "ISOMITTED(OFFSET(A1,A13,0))",
      "ISOMITTED(INDIRECT(A13))",
      "ISOMITTED(IF(A13,A1,A2))",
      "ISOMITTED(INDEX(A1:A3,A13))",
      "ISOMITTED(IF(A13,(A1,B1),A2))",
    ].forEach((formula) => assert.equal(answer(`=${formula}`), false, formula));
  });

  it("is TRUE only for an omitted parameter written alone; a choice naming one is FALSE (main: TRUE beside a union)", () => {
    assert.equal(answer("=LAMBDA(x,ISOMITTED(x))()"), true);
    assert.equal(answer("=LAMBDA(x,ISOMITTED(( x )))()"), true);
    assert.equal(answer("=LAMBDA(x,ISOMITTED(IF(TRUE,x)))()"), false);
    assert.equal(answer("=LAMBDA(x,ISOMITTED(IF(TRUE,x,(A1,B1))))()"), false);
    assert.equal(answer("=LAMBDA(x,ISOMITTED(-x))()"), false);
  });

  it("answers as FALSE written there does, also where main read the call another way (main: TRUE)", () => {
    assert.deepEqual(answer('=AND("a"&ISOMITTED("t"),TRUE)'), answer('=AND("a"&FALSE,TRUE)'));
  });

  it("keeps an argument count ISOMITTED refuses", () => {
    assert.deepEqual(answer("=ISOMITTED()"), answer("=ISOMITTED(1,2)"));
    assert.equal(answer("=ISOMITTED(,)"), false);
  });
});
