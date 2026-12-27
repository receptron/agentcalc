// A drawing range argument read after a scalar draw the call reads first answers the error it decides on, drawn after
// that draw in written order, as the same arguments bound by LET do (#605).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 4 }]] };

/** What `formula` (no `=`) answers alone in the formula sheet's first cell, and how many times RAND was called. */
function measured(formula: string): [CellValue, number] {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand !== undefined);
  const calls: number[] = [];
  functionRegistry.register({ ...rand, handler: (args, context) => (calls.push(1), rand.handler(args, context)) });
  try {
    return [valuesOn([STORED], [`=${formula}`])[0] ?? null, calls.length];
  } finally {
    functionRegistry.register(rand);
  }
}

/** The cell's third draw, as a formula drawing nothing else sees it. */
const [DRAWN_THIRD] = measured("LET(a,RAND(),b,RAND(),RAND())");

describe("a drawing range argument after a scalar draw", () => {
  // Each formula beside the same arguments bound by LET in written order.
  const PAIRS: readonly (readonly [string, string])[] = [
    ["COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,a,b,1))"],
    ["SUMIFS(S!A1,S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),SUMIFS(S!A1,S!A1,a,b,1))"],
    // The range decides on the second draw, so a reversed order would choose the other error.
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<0.5,1/0,NA()),1)", "LET(a,RAND(),b,IF(RAND()<0.5,1/0,NA()),COUNTIFS(S!A1,a,b,1))"],
    ["COUNTIFS(S!A1:A2,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1:A2,a,b,1))"],
    // Two earlier draws, then a decision on the third: D3 alone falls past the threshold.
    ["COUNTIFS(S!A1,RAND(),S!A1,RAND(),IF(RAND()<0.7,1/0,NA()),1)", "LET(a,RAND(),b,RAND(),c,IF(RAND()<0.7,1/0,NA()),COUNTIFS(S!A1,a,S!A1,b,c,1))"],
    [
      "SUMIFS(S!A1:A2,S!A1:A2,RAND(),S!A1:A2,RAND(),IF(RAND()<0.5,1/0,NA()),1)",
      "LET(a,RAND(),b,RAND(),c,IF(RAND()<0.5,1/0,NA()),SUMIFS(S!A1:A2,S!A1:A2,a,S!A1:A2,b,c,1))",
    ],
    // A range settled as a value, a cell or a range of the formula's own sheet, read with the earlier draw written back.
    ["COUNTIFS(S!A1,RAND(),RAND(),1)", "LET(a,RAND(),b,RAND(),COUNTIFS(S!A1,a,b,1))"],
    ["SUMIFS(S!A1,S!A1,RAND(),RAND(),1)", "LET(a,RAND(),b,RAND(),SUMIFS(S!A1,S!A1,a,b,1))"],
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<2,1,2),1)", "LET(a,RAND(),b,IF(RAND()<2,1,2),COUNTIFS(S!A1,a,b,1))"],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,"x",1),"x")', 'LET(a,RAND(),b,IF(RAND()<2,"x",1),COUNTIFS(S!A1,a,b,"x"))'],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,B1,1),"")', 'LET(a,RAND(),b,IF(RAND()<2,B1,1),COUNTIFS(S!A1,a,b,""))'],
    ['COUNTIFS(S!A1:A2,RAND(),IF(RAND()<2,B1:B2,1),"")', 'LET(a,RAND(),b,IF(RAND()<2,B1:B2,1),COUNTIFS(S!A1:A2,a,b,""))'],
    // Inside a callback, beside array criteria: each call settles its own range.
    ["MAP({1;2},LAMBDA(v,COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),v)))", "MAP({1;2},LAMBDA(v,LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,a,b,v))))"],
    [
      "MAP({1;2},LAMBDA(v,COUNTIFS(S!A1,RAND(),IF(RAND()<0.5,1/0,NA()),v)))",
      "MAP({1;2},LAMBDA(v,LET(a,RAND(),b,IF(RAND()<0.5,1/0,NA()),COUNTIFS(S!A1,a,b,v))))",
    ],
    ["LAMBDA(v,COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),v))(1)", "LAMBDA(v,LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,a,b,v)))(1)"],
    ["COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),{1})", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,a,b,{1}))"],
    ["COUNTIFS(S!A1,{1},S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,{1},S!A1,a,b,1))"],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,S!A1,1),"<1")', 'LET(a,RAND(),b,IF(RAND()<2,S!A1,1),COUNTIFS(S!A1,a,b,"<1"))'],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,S!A1:A2,1),">0")', 'LET(a,RAND(),b,IF(RAND()<2,S!A1:A2,1),COUNTIFS(S!A1,a,b,">0"))'],
  ];
  it("answers and draws as its LET form", () => {
    assert.deepEqual(
      PAIRS.map(([formula]) => measured(formula)),
      PAIRS.map(([, bound]) => measured(bound)),
    );
  });

  it("draws nothing after the range's error", () => {
    assert.deepEqual(measured('IFERROR(COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),1,S!A1,RAND()),"E")'), ["E", 1]);
    assert.deepEqual(measured("COUNTIFS(S!A1,RAND(),IF(TRUE,NA(),RAND()),1,S!A1,RAND(),IF(TRUE,1/0,RAND()),1)"), ["#N/A", 1]);
  });

  it("draws once under a probe that reads the call twice", () => {
    assert.deepEqual(measured("ISERROR(COUNTIFS(S!A1,RAND(),IF(RAND()<2,1/0,1),1)+0)"), [true, 2]);
    assert.deepEqual(measured("IFERROR(COUNTIFS(S!A1,RAND(),RAND(),1)+0,RAND())"), [0, 2]);
  });
});

describe("a drawing range argument read as before", () => {
  // Each answer and draw count is main's.
  const AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
    ["COUNTIFS(S!A1,RAND(),S!A1,RAND()+1,IF(TRUE,1/0,RAND()),1)", "#VALUE!", 2],
    ["COUNTIFS(S!A1,RAND(),1/0,1)", "#DIV/0!", 0],
    ["COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),{1,2})", "#VALUE!", 2],
    ["COUNTIFS({1},RAND(),IF(RAND()<0.5,NA(),RANDARRAY(0)),1,#REF!,1)", "#REF!", 0],
    ["COUNTIF(IF(TRUE,1/0,RAND()),RAND())", "#DIV/0!", 0],
    ["COUNTIFS(#REF!,RAND(),IF(TRUE,1/0,RAND()),1)", "#REF!", 0],
    ["COUNTIFS(Missing!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "#REF!", 0],
    // XLOOKUP is left out: a probe around it reads the call twice.
    ["XLOOKUP(RAND(),IF(TRUE,1/0,RAND()),S!A1)", "#N/A", 1],
    ["XLOOKUP(RAND(),IF(RAND()<0.5,1/0,NA()),S!A1)", "#N/A", 1],
    ["XLOOKUP(RAND(),IF(TRUE,1/0,RAND()),S!A1,,0,RAND())", "#VALUE!", 2],
    ["IFERROR(XLOOKUP(RAND(),IF(RAND()<2,1/0,1),S!A1)+0,RAND())", DRAWN_THIRD, 3],
    ["XLOOKUP(RAND(),S!A1,RAND(),42,1)", "#N/A", 1],
  ];
  it("keeps main's answer and draws", () => {
    assert.deepEqual(
      AS_BEFORE.map(([formula]) => measured(formula)),
      AS_BEFORE.map(([, value, draws]) => [value, draws]),
    );
  });
});
