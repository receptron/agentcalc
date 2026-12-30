// An IFERROR or IFNA beside `:` whose first argument answers a value by its grammar (valueGrammar.ts) passes its
// fallback reference where it catches that value, calculated once (#712); one whose first may answer a reference is
// read as on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2:A3 blank: the issue's sheet. The formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [""], [""]];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

const expectAnswers = (cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(shown(valueBelow(ROWS, formula)), expected, formula));

// A draw beside a LET name's value, and the same formula with the value written in place: both draw the inner RAND.
const NAMED_BESIDE_DRAW: readonly (readonly [string, string])[] = [
  ["=IFERROR(LET(d,1,NA()+SUM(A1:IFERROR(RAND()/d,A3))),RAND())", "=IFERROR(NA()+SUM(A1:IFERROR(RAND()/1,A3)),RAND())"],
  ["=IFERROR(LET(d,1,OFFSET(1,A1:IFERROR(RAND()/d,A3),0)),RAND())", "=IFERROR(OFFSET(1,A1:IFERROR(RAND()/1,A3),0),RAND())"],
];
// A draw beside an elementwise call of the name, which stays lifted over it: held back, so the fallback draws first.
const LIFTED_BESIDE_DRAW = [
  "=IFERROR(LET(d,1,NA()+SUM(A1:IFERROR(RAND()/SQRT(d),A3))),RAND())",
  "=IFERROR(LET(d,1,OFFSET(1,A1:IFERROR(RAND()/SQRT(d),A3),0)),RAND())",
];
const SCRIPTED_DRAWS = [0.3, 0.8];

const expectDrawn = (formulas: readonly string[], expected: { answer: number; draws: number }): void => {
  const counted: StoredCellValue[][] = [[1], [2], [3]];
  formulas.forEach((formula) =>
    assert.deepEqual(
      withScriptedDraws(SCRIPTED_DRAWS, () => valueBelow(counted, formula)),
      expected,
      formula,
    ),
  );
};

describe("a catcher beside `:` whose first argument answers a value", () => {
  it("passes its fallback reference where it catches that value, on either side of `:`", () => {
    expectAnswers([
      ["=SUM(IFERROR(1/0,A1):A3)", 1],
      ["=SUM(A1:IFERROR(1/0,A3))", 1],
      ["=SUM(A1:IFERROR(1/0,A2))", 1],
      ["=SUM(IFERROR(1/0,A2):A3)", 0],
      ["=COUNTBLANK(IFERROR(1/0,A2):A3)", 2],
      ["=SUM(A1:IFERROR((1/0),A3))", 1],
      ["=SUM(A1:IFNA(NA(),A3))", 1],
      ["=SUM(A1:IFERROR(SQRT(-1),A3))", 1],
    ]);
  });

  it("passes it where the first argument reads a name LET binds to one value", () => {
    expectAnswers([
      ["=LET(d,1,SUM(IFERROR(d/0,A1):A3))", 1],
      ["=LET(d,1,SUM(A1:IFERROR(d/0,A3)))", 1],
      ["=LET(d,RANDBETWEEN(1,1),SUM(IFERROR(d/0,A1):A3))", 1],
    ]);
  });

  it("answers the range end's error where it does not catch the value", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(1+1,A3))", "#VALUE!"],
      ["=SUM(A1:IFNA(1/0,A3))", "#DIV/0!"],
      ['=SUM(IFERROR("x"&1,A3):A3)', "#VALUE!"],
    ]);
  });

  // Each answer is origin/main's for the same formula, the time read from `1:0` included; this change leaves them.
  it("answers as main does where the first may answer a reference or a table", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(IF(TRUE,A2),A3))", 1 / 24],
      ["=SUM(A1:IFERROR(INDEX(A1:A3,2),A3))", 1 / 24],
      ["=SUM(A1:IFERROR(+A2,A3))", "#VALUE!"],
      ["=SUM(A1:IFERROR(A1:A2/0,A3))", "#VALUE!"],
      ["=LET(d,{1;2},SUM(A1:IFERROR(d/0,A3)))", "#VALUE!"],
    ]);
  });

  // A sign before a sign answers its operand as written, a reference here, so these read as on main too.
  it("passes a first argument written with repeated signs as the reference it is", () => {
    const counted: StoredCellValue[][] = [[1], [2], [3]];
    ["=ROWS(A1:IFERROR(++A2,A3))", "=ROWS(IFERROR(++A2,A3):A3)", "=ROWS(A1:IFNA(++A2,A3))", "=ROWS(A1:IFERROR(+ +A2,A3))"].forEach((formula) =>
      assert.equal(valueBelow(counted, formula), 2, formula),
    );
  });

  // The ROWS answer is origin/main's, the same as with the quote left out of the literal.
  it("reads a text literal holding a quote as text", () => {
    const counted: StoredCellValue[][] = [[1], [""], [3]];
    assert.equal(valueBelow(counted, '=ROWS(A1:IFERROR(IF(TRUE,A2,"a""b)+"),A3))'), 1);
    assert.equal(valueBelow(counted, '=SUM(A1:IFERROR("a""b"+1,A3))'), 4);
  });
});

describe("a draw in a catcher's first argument beside `:`, beside a LET name's value", () => {
  // A LET name's value reads as its text written in place, so a draw beside it draws as `RAND()/1` does.
  it("draws first as with the value written in place", () => expectDrawn(NAMED_BESIDE_DRAW.flat(), { answer: 0.8, draws: 2 }));

  it("is held back beside an elementwise call of the name, as main does", () => expectDrawn(LIFTED_BESIDE_DRAW, { answer: 0.3, draws: 1 }));
});

describe("a catcher beside `:` whose first argument wraps a LET name's value in an elementwise call", () => {
  it("passes the fallback where every value the call is lifted over is one held value", () => {
    expectAnswers([
      ["=LET(d,1,SUM(A1:IFERROR(SQRT(-d),A3)))", 1],
      ["=LET(d,1,SUM(IFERROR(SQRT(-d),A1):A3))", 1],
      ["=LET(d,1,SUM(A1:IFERROR(SQRT(ABS(-d)*-1),A3)))", 1],
    ]);
  });

  // Each answer is origin/main's, the time read from `1:0` included: a table held, a range lifted over, or a call that
  // is not elementwise reads as on main.
  it("answers as main does where the call may be lifted over a table", () => {
    expectAnswers([
      ["=LET(d,{1;2},SUM(A1:IFERROR(SQRT(-d),A3)))", "#VALUE!"],
      ["=LET(d,1,SUM(A1:IFERROR(SQRT(-A1:A2),A3)))", "#VALUE!"],
      ["=LET(d,1,SUM(A1:IFERROR(SEQUENCE(d)/0,A3)))", 1 / 24],
    ]);
  });
});
