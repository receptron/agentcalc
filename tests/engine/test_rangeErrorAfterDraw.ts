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

describe("a drawing range argument after a scalar draw", () => {
  // Each formula beside the same arguments bound by LET in written order.
  const PAIRS: readonly (readonly [string, string])[] = [
    ["COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,a,b,1))"],
    ["SUMIFS(S!A1,S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),SUMIFS(S!A1,S!A1,a,b,1))"],
    ["XLOOKUP(RAND(),IF(TRUE,1/0,RAND()),S!A1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),XLOOKUP(a,b,S!A1))"],
    // The range decides on the second draw, so a reversed order would choose the other error.
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<0.5,1/0,NA()),1)", "LET(a,RAND(),b,IF(RAND()<0.5,1/0,NA()),COUNTIFS(S!A1,a,b,1))"],
    ["XLOOKUP(RAND(),IF(RAND()<0.5,1/0,NA()),S!A1)", "LET(a,RAND(),b,IF(RAND()<0.5,1/0,NA()),XLOOKUP(a,b,S!A1))"],
    ["COUNTIFS(S!A1:A2,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1:A2,a,b,1))"],
    ["XLOOKUP(RAND(),IF(TRUE,1/0,RAND()),S!A1,NA())", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),XLOOKUP(a,b,S!A1,NA()))"],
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
    assert.deepEqual(measured("XLOOKUP(RAND(),IF(TRUE,1/0,RAND()),S!A1,,0,RAND())"), ["#DIV/0!", 1]);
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
  ];
  it("keeps main's answer and draws", () => {
    assert.deepEqual(
      AS_BEFORE.map(([formula]) => measured(formula)),
      AS_BEFORE.map(([, value, draws]) => [value, draws]),
    );
  });
});
