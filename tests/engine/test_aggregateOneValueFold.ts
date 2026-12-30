// AGGREGATE's reference form binds an argument holding a one-value fold (`REDUCE(1,{100},RANDBETWEEN)`) as LET binds
// it: the fold is drawn once, in written order, and the argument read as the value it answers.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { foldsReadNoCell, withoutOneValueFolds } from "../../src/engine/oneValueFolds.ts";
import "../../src/engine/index.ts";

const FOLD = "REDUCE(1,{100},RANDBETWEEN)";

/** What `formula` (no `=`) answers with RAND scripted, and the draws it takes. */
const measured = (formula: string): { answer: unknown; draws: number } => withScriptedDraws([0.1, 0.2, 0.3, 0.4], () => answer(`=${formula}`));

describe("AGGREGATE over an argument holding a one-value fold (#879)", () => {
  it("draws the fold once and answers as the argument bound by LET", () => {
    [
      [`AGGREGATE(9,6,IF(${FOLD}>50,1,4))`, `LET(b,IF(${FOLD}>50,1,4),AGGREGATE(9,6,b))`],
      [`AGGREGATE(9,6,${FOLD})`, `LET(b,${FOLD},AGGREGATE(9,6,b))`],
      [`AGGREGATE(1,4,A1:A2,${FOLD}+1)`, `LET(b,${FOLD}+1,AGGREGATE(1,4,A1:A2,b))`],
      [`AGGREGATE(2,4,A1:A2,IF(${FOLD}>50,TRUE,"2"))`, `LET(b,IF(${FOLD}>50,TRUE,"2"),AGGREGATE(2,4,A1:A2,b))`],
      [`AGGREGATE(9,4,IFERROR(${FOLD}/0,"2"),A1)`, `LET(b,IFERROR(${FOLD}/0,"2"),AGGREGATE(9,4,b,A1))`],
      [`AGGREGATE(9,6,IF(${FOLD}>50,1,4),${FOLD})`, `LET(a,IF(${FOLD}>50,1,4),b,${FOLD},AGGREGATE(9,6,a,b))`],
      [`AGGREGATE(9,6,IF(${FOLD}>50,${FOLD},0))`, `LET(b,IF(${FOLD}>50,${FOLD},0),AGGREGATE(9,6,b))`],
      [`AGGREGATE(9+0,6,IF(${FOLD}>50,1,4))`, `LET(b,IF(${FOLD}>50,1,4),AGGREGATE(9+0,6,b))`],
      ['AGGREGATE(9,6,IF(REDUCE("x",{1;2},(RANDBETWEEN))>50,1,4))', 'LET(b,IF(REDUCE("x",{1;2},(RANDBETWEEN))>50,1,4),AGGREGATE(9,6,b))'],
    ].forEach(([inline = "", bound = ""]) => assert.deepEqual(measured(inline), measured(bound), inline));
  });

  it("draws it in written order beside another drawing argument and before drawing options", () => {
    [
      [`AGGREGATE(9,6,IF(${FOLD}>50,1,4),RAND())`, `LET(a,IF(${FOLD}>50,1,4),b,RAND(),AGGREGATE(9,6,a,b))`],
      [`AGGREGATE(9,6,RAND(),IF(${FOLD}>50,1,4))`, `LET(a,RAND(),b,IF(${FOLD}>50,1,4),AGGREGATE(9,6,a,b))`],
      [`AGGREGATE(9,4+0*RAND(),A1:A2,IF(${FOLD}>50,1,4))`, `LET(b,IF(${FOLD}>50,1,4),AGGREGATE(9,4+0*RAND(),A1:A2,b))`],
    ].forEach(([inline = "", bound = ""]) => assert.deepEqual(measured(inline), measured(bound), inline));
  });

  // Main's readings: a cell read, a fold stepping through cells, an Information call and the array form are not bound.
  it("reads as before where the argument reads a cell or calls a function the bound values leave out", () => {
    [
      [`AGGREGATE(9,6,A1+${FOLD})`, 84, 2],
      ["AGGREGATE(9,6,REDUCE(1,A1:A2,RANDBETWEEN)+0)", 6, 4],
      [`AGGREGATE(9,6,ISNUMBER(${FOLD}))`, 0, 2],
      [`AGGREGATE(14,6,IF(${FOLD}>50,1,4))`, "#VALUE!", 0],
    ].forEach(([formula, expected, draws]) => assert.deepEqual(measured(String(formula)), { answer: expected, draws }, String(formula)));
  });
});

describe("foldsReadNoCell", () => {
  it("takes folds stepping through a literal or an array constant of literals, and text holding no fold", () => {
    [FOLD, `IF(${FOLD}>50,1,4)`, 'REDUCE(1,{1,"a";TRUE,-2.5E1},RANDBETWEEN)', "REDUCE(1,5,RANDBETWEEN)", "ABS(1)", ""].forEach((text) =>
      assert.equal(foldsReadNoCell(text), true, text),
    );
  });

  it("turns away a fold stepping through a range, a cell, a calculation or a constant holding an error", () => {
    [
      "REDUCE(1,A1:A2,RANDBETWEEN)",
      "REDUCE(1,A1,RANDBETWEEN)",
      "REDUCE(1,SEQUENCE(2),RANDBETWEEN)",
      "REDUCE(1,{#N/A},RANDBETWEEN)",
      `${FOLD}+REDUCE(1,B1:B2,RAND)`,
    ].forEach((text) => assert.equal(foldsReadNoCell(text), false, text));
  });
});

describe("withoutOneValueFolds", () => {
  it("writes each fold as the stand-in given, 0 by default", () => {
    assert.equal(withoutOneValueFolds(`IF(${FOLD}>50,${FOLD},4)`), "IF(0>50,0,4)");
    assert.equal(withoutOneValueFolds(`IF(${FOLD}>50,1,4)`, "ABS(0)"), "IF(ABS(0)>50,1,4)");
    assert.equal(withoutOneValueFolds("IF(RAND()>50,1,4)", "ABS(0)"), "IF(RAND()>50,1,4)");
  });
});
