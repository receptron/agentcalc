// ROWS and COLUMNS size an argument holding a one-value fold (`REDUCE(1,{100},RANDBETWEEN)`) by the reading the call
// took of it ahead, as LET binding the fold does, rather than calculating it again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLoneFoldExpression } from "../../src/engine/oneValueFolds.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const FOLD = "REDUCE(1,{100},RANDBETWEEN)";
// Draws from the fold's own stream (RAND answers its own script), so a draw taken out of order changes the answer.
const DRAW = "RANDBETWEEN(1,100)";

/** What `formula` (no `=`) answers below cells holding 1 and 2, with RAND scripted, and the draws it takes. */
const measured = (formula: string): { answer: unknown; draws: number } => withScriptedDraws([0.1, 0.2, 0.3], () => valueBelow([[1], [2]], `=${formula}`));

describe("ROWS and COLUMNS of an argument holding a one-value fold (#879)", () => {
  it("draw the fold once and answer as the fold bound by LET", () => {
    [
      [`ROWS(${FOLD}>50)`, `LET(b,${FOLD},ROWS(b>50))`],
      [`COLUMNS(${FOLD}>50)`, `LET(b,${FOLD},COLUMNS(b>50))`],
      [`ROWS(${FOLD})`, `LET(b,${FOLD},ROWS(b))`],
      [`COLUMNS(${FOLD}>{1,2})`, `LET(b,${FOLD},COLUMNS(b>{1,2}))`],
      [`ROWS(${FOLD}/0)`, `LET(b,${FOLD},ROWS(b/0))`],
      [`ROWS(-${FOLD}^2>=1E+2)`, `LET(b,${FOLD},ROWS(-b^2>=1E+2))`],
      ['ROWS(REDUCE("x",{1;2},(RANDBETWEEN))>50)', 'LET(b,REDUCE("x",{1;2},(RANDBETWEEN)),ROWS(b>50))'],
      ["COLUMNS(REDUCE(1,A1:A2,RANDBETWEEN))", "LET(b,REDUCE(1,A1:A2,RANDBETWEEN),COLUMNS(b))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  // Main's readings: outside a whole-cell call another draw may run out of order around the reading ahead, and an
  // argument that is not one fold beside literals and operators may draw more than once or out of order within it.
  it("read as before outside a whole-cell call or where the argument is not one fold beside literals and operators", () => {
    [
      [`ROWS(IF(${FOLD}>50,{1;2},1))`, 2, 2],
      [`ROWS(${FOLD}+${FOLD}>110)`, 1, 4],
      [`ROWS(SEQUENCE(1+(${FOLD}+${FOLD}>110)))`, 1, 8],
      [`COLUMNS(SEQUENCE(1,1+(${FOLD}+${FOLD}>110)))`, 1, 8],
      // ABS over a one-cell array answers one, so SEQUENCE is lifted over it and answers one row (#979); draws are main's.
      [`ROWS(SEQUENCE(ABS(${FOLD}+SEQUENCE(1))))`, 1, 4],
      [`ROWS(SEQUENCE(${FOLD}))&"|"&${FOLD}&"|"&${DRAW}`, "87|85|34", 4],
      [`ROWS(SEQUENCE(1+(${FOLD}>50)))+0*${FOLD}+0*${DRAW}`, 2, 4],
      [`ROWS(${FOLD}>A1)`, 1, 2],
      [`${DRAW}&"|"&ROWS(${FOLD}>50)&"|"&${DRAW}`, "85|1|34", 4],
      [`ROWS(${FOLD}>50)&"|"&${FOLD}&"|"&${DRAW}`, "1|85|34", 4],
      [`ROWS(${FOLD})+0`, 1, 2],
      [`ROWS(REDUCE(1,${FOLD},RANDBETWEEN)>50)`, 1, 4],
      [`COLUMNS(REDUCE(1,${FOLD},RANDBETWEEN)>50)`, 1, 4],
      [`ROWS(${FOLD}=TRUE())`, 1, 2],
      ["ROWS(RAND()>0.5)", 1, 1],
      ["COLUMNS(REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))>50)", 1, 1],
    ].forEach(([formula, expected, draws]) => assert.deepEqual(measured(String(formula)), { answer: expected, draws }, String(formula)));
  });
});

describe("isLoneFoldExpression", () => {
  it("accepts one fold calling nothing in its arguments beside only literals and operators", () => {
    [FOLD, `${FOLD}>50`, `-${FOLD}^2>=1E+2`, `${FOLD}&"A1"`, `${FOLD}>{1,2}`, `${FOLD}=TRUE`, "REDUCE(1,A1:A2,RANDBETWEEN)", `${FOLD}%`].forEach((text) =>
      assert.equal(isLoneFoldExpression(text), true, text),
    );
  });

  it("refuses a second or nested fold, a call, a name, a reference or no fold", () => {
    [
      `${FOLD}+${FOLD}`,
      `ABS(${FOLD})`,
      `${FOLD}>A1`,
      `${FOLD}>$B$1`,
      `${FOLD}>S!A1`,
      `${FOLD}>E1`,
      `${FOLD}>bq`,
      `${FOLD}>#REF!`,
      `${FOLD}>@A1`,
      "1+2",
      "",
      `REDUCE(1,${FOLD},RANDBETWEEN)`,
      "REDUCE(1,SEQUENCE(2),RANDBETWEEN)",
      `${FOLD}=TRUE()`,
      `${FOLD}=FALSE ()`,
      `${FOLD}=TRUEFALSE`,
      `${FOLD}>é`,
      `${FOLD}>TRUE.FALSE`,
      `${FOLD}>FALSE.1`,
      `${FOLD}>TRUE.1()`,
      `${FOLD}>1.TRUE`,
      `${FOLD}>_TRUE`,
    ].forEach((text) => assert.equal(isLoneFoldExpression(text), false, text));
  });
});
