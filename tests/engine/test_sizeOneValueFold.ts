// ROWS and COLUMNS size an argument holding a one-value fold (`REDUCE(1,{100},RANDBETWEEN)`) by the reading the call
// took of it ahead, as LET binding the fold does, rather than calculating it again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
      [`${DRAW}&"|"&ROWS(${FOLD}>50)&"|"&${DRAW}`, `LET(a,${DRAW},b,${FOLD},c,${DRAW},a&"|"&ROWS(b>50)&"|"&c)`],
      [`ROWS(${FOLD}>50)&"|"&${DRAW}`, `LET(b,${FOLD},ROWS(b>50)&"|"&${DRAW})`],
      ['ROWS(REDUCE("x",{1;2},(RANDBETWEEN))>50)', 'LET(b,REDUCE("x",{1;2},(RANDBETWEEN)),ROWS(b>50))'],
      ["COLUMNS(REDUCE(1,A1:A2,RANDBETWEEN))", "LET(b,REDUCE(1,A1:A2,RANDBETWEEN),COLUMNS(b))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  // Main's readings: a choice handing the fold's draw is not read ahead, and an argument holding no fold is read as written.
  it("read as before where the argument was not read ahead or holds no fold", () => {
    [
      [`ROWS(IF(${FOLD}>50,{1;2},1))`, 2, 2],
      ["ROWS(RAND()>0.5)", 1, 1],
      ["COLUMNS(REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))>50)", 1, 1],
    ].forEach(([formula, expected, draws]) => assert.deepEqual(measured(String(formula)), { answer: expected, draws }, String(formula)));
  });
});
