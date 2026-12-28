// An INDEX picking a blank cell by a drawn position keeps the blank, as the position bound by LET does (#809).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const DRAWS = [0.4, 0.4, 0.4];
const drawn = (formula: string) => withScriptedDraws(DRAWS, () => answer(formula));

const BLANK_PICKS = [
  "INDEX(A10:A11,1+1+0*RAND())",
  "INDEX(A10:A11,SUM(2+0*RAND()))",
  "INDEX(A11:B12,1+0*RAND(),2)",
  "INDEX(A10:A11,2+0*RAND(),1,1)",
  "INDEX((A10:A11,B10:B11),2+0*RAND(),1,2)",
  "INDEX(A10:A11,2+0*RAND(),0)",
];

const READERS: [string, (pick: string) => string, string | boolean | number][] = [
  ["ISBLANK", (pick) => `=ISBLANK(${pick})`, true],
  ["ISNUMBER", (pick) => `=ISNUMBER(${pick})`, false],
  ["a join", (pick) => `=${pick}&"x"`, "x"],
  ["a join through IF", (pick) => `=IF(TRUE,${pick})&"x"`, "x"],
  ["the cell", (pick) => `=${pick}`, 0],
];

describe("an INDEX whose position draws, picking a blank cell", () => {
  BLANK_PICKS.forEach((pick) => {
    READERS.forEach(([reader, write, expected]) => {
      it(`reads the blank under ${reader}: ${pick}`, () => {
        assert.deepEqual(drawn(write(pick)), { answer: expected, draws: 1 });
      });
    });
  });

  it("answers as the position bound by LET", () => {
    assert.deepEqual(drawn("=ISBLANK(INDEX(A10:A11,1+1+0*RAND()))"), drawn("=LET(p,1+1+0*RAND(),ISBLANK(INDEX(A10:A11,p)))"));
  });

  it("reads a value INDEX picks from as that value, whatever A1 holds", () => {
    assert.deepEqual(drawn("=INDEX(5,1+0*RAND())"), { answer: 5, draws: 1 });
    assert.deepEqual(drawn("=INDEX(SUM(1,2),1+0*RAND())"), { answer: 3, draws: 1 });
  });

  it("reads a filled cell and an array's element as before", () => {
    assert.deepEqual(drawn("=ISBLANK(INDEX(A10:A11,1+0*RAND()))"), { answer: false, draws: 1 });
    assert.deepEqual(drawn("=INDEX(A10:A11,1+0*RAND())"), { answer: answer("=A10"), draws: 1 });
    assert.deepEqual(drawn("=ISBLANK(INDEX({1;2},2+0*RAND()))"), { answer: false, draws: 1 });
  });
});
