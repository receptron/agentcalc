// A drawing range argument read after a scalar draw the call reads first answers the error it decides on, drawn after
// that draw in written order, as the same arguments bound by LET do (#605).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 4 }]] };
// A criterion matches a stored number cut to these places (the engine matches the draw so cut, not the draw itself).
const COMPARED_SCALE = 1e15;

/** What `formula` (no `=`) answers alone in the formula sheet's first cell beside `sheet`, and how many times RAND was
 *  called. */
function measuredOn(sheet: typeof STORED, formula: string): [CellValue, number] {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand !== undefined);
  const calls: number[] = [];
  functionRegistry.register({ ...rand, handler: (args, context) => (calls.push(1), rand.handler(args, context)) });
  try {
    return [valuesOn([sheet], [`=${formula}`])[0] ?? null, calls.length];
  } finally {
    functionRegistry.register(rand);
  }
}

const measured = (formula: string): [CellValue, number] => measuredOn(STORED, formula);

/** The cell's third draw, as a formula drawing nothing else sees it. */
const [DRAWN_THIRD] = measured("LET(a,RAND(),b,RAND(),RAND())");
/** The cell's second draw. */
const [DRAWN_SECOND] = measured("LET(a,RAND(),RAND())");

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
    // A range settled as a value, read with the earlier draw written back.
    ["COUNTIFS(S!A1,RAND(),RAND(),1)", "LET(a,RAND(),b,RAND(),COUNTIFS(S!A1,a,b,1))"],
    ["SUMIFS(S!A1,S!A1,RAND(),RAND(),1)", "LET(a,RAND(),b,RAND(),SUMIFS(S!A1,S!A1,a,b,1))"],
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<2,1,2),1)", "LET(a,RAND(),b,IF(RAND()<2,1,2),COUNTIFS(S!A1,a,b,1))"],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,"x",1),"x")', 'LET(a,RAND(),b,IF(RAND()<2,"x",1),COUNTIFS(S!A1,a,b,"x"))'],
    [
      "COUNTIFS(S!A1,RAND(),IFS(AND(RAND()<2,OR(TRUE,FALSE)),SWITCH(1,1,1/0,0),TRUE,1),1)",
      "LET(a,RAND(),b,IFS(AND(RAND()<2,OR(TRUE,FALSE)),SWITCH(1,1,1/0,0),TRUE,1),COUNTIFS(S!A1,a,b,1))",
    ],
    ["COUNTIFS(S!A1,RAND(),IFERROR(NA()+0,RAND()),1)", "LET(a,RAND(),b,IFERROR(NA()+0,RAND()),COUNTIFS(S!A1,a,b,1))"],
    // A negative number too small to write plainly in a calculation.
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<2,0-1E-310,1),1)", "LET(a,RAND(),b,IF(RAND()<2,0-1E-310,1),COUNTIFS(S!A1,a,b,1))"],
    ["SUMIFS(S!A1,S!A1,RAND(),IF(RAND()<2,0-1E-310,1),1)", "LET(a,RAND(),b,IF(RAND()<2,0-1E-310,1),SUMIFS(S!A1,S!A1,a,b,1))"],
    // Beside one-element criteria.
    ["COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),{1})", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,a,b,{1}))"],
    ["COUNTIFS(S!A1,{1},S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "LET(a,RAND(),b,IF(TRUE,1/0,RAND()),COUNTIFS(S!A1,{1},S!A1,a,b,1))"],
  ];
  it("answers and draws as its LET form", () => {
    assert.deepEqual(
      PAIRS.map(([formula]) => measured(formula)),
      PAIRS.map(([, bound]) => measured(bound)),
    );
  });
});

describe("a drawing range argument read as before", () => {
  // Each answer and draw count is main's.
  const AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
    ["COUNTIFS(S!A1,RAND(),S!A1,RAND()+1,IF(TRUE,1/0,RAND()),1)", "#VALUE!", 2],
    ["COUNTIFS(S!A1,RAND(),1/0,1)", "#DIV/0!", 0],
    // A range that may settle as a reference: as its LET form already did on main.
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,S!A1,1),"<1")', 0, 2],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,S!A1:A2,1),">0")', "#VALUE!", 2],
    // A reference call resolved, and drawn, ahead of the call.
    ["COUNTIFS(S!A1,RAND(),1/(RAND()<0.7),1,OFFSET(B1,INT(RAND()),0),1)", "#VALUE!", 2],
    ["SUMIFS(S!A1,S!A1,RAND(),1/(RAND()<0.7),1,OFFSET(B1,INT(RAND()),0),1)", "#VALUE!", 2],
    ['COUNTIFS(S!A1,RAND(),1/(RAND()<0.7),1,INDIRECT("B"&RANDBETWEEN(1,2)),1)', "#VALUE!", 1],
    // A later argument that samples.
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<0.7,1/0,NA()),SAMPLE({1;2},1))", "#VALUE!", 1],
    ["SUMIFS(S!A1,S!A1,RAND(),IF(RAND()<0.7,1/0,NA()),SAMPLE({1;2},1))", "#VALUE!", 1],
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<0.7,1/0,NA()),LHS(1,1))", "#VALUE!", 1],
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<0.7,1/0,NA()),RANDOM.DRAW("normal",{0,1},1))', "#VALUE!", 1],
    // An earlier draw written with a unary `+`.
    ["COUNTIFS(S!A1,+RAND(),RAND(),1)", "#VALUE!", 1],
    ["SUMIFS(S!A1,S!A1,+RAND(),RAND(),1)", "#VALUE!", 1],
    ["COUNTIFS(S!A1,++RAND(),RAND(),1)", "#VALUE!", 1],
    // Read as a range, or again, by a call around it, or not the cell's whole formula.
    ["LAMBDA(v,COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),v))(1)", "#VALUE!", 1],
    ["ISERROR(COUNTIFS(S!A1,RAND(),IF(RAND()<2,1/0,1),1)+0)", true, 1],
    ["IFERROR(COUNTIFS(S!A1,RAND(),RAND(),1)+0,RAND())", DRAWN_SECOND, 2],
    ["COUNTIF(COUNTIFS({1},RAND(),RAND(),1),0)", "#VALUE!", 1],
    ["MATCH(0,COUNTIFS({1},RAND(),RAND(),1),0)", "#VALUE!", 1],
    ["COUNTIF(SUMIFS({1},{1},RAND(),RAND(),1),0)", "#VALUE!", 1],
    ["COUNTIFS(COUNTIFS({1},RAND(),RAND(),1),0)", "#VALUE!", 1],
    ["COUNTIFS(S!A1,RAND(),IFNA(NA()+0,RAND()),1)", "#VALUE!", 1],
    ["SUMIFS(S!A1,S!A1,RAND(),IFNA(NA()+0,RAND()),1)", "#VALUE!", 1],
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
    // A range that may settle as a reference, a later drawing argument (a reference choice is resolved, and drawn, ahead
    // of the call), or a second drawing range.
    ['COUNTIFS(S!A1,RAND(),IF(RAND()<2,B1,1),"")', 0, 2],
    ['COUNTIFS(S!A1:A2,RAND(),IF(RAND()<2,B1:B2,1),"")', 0, 2],
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<2,IF(TRUE,B1,1),0),1)", "#VALUE!", 1],
    ["COUNTIFS(S!A1,RAND(),IF(RAND()<0.7,1/0,NA()),1,IF(RAND()<2,B1,0),1)", "#VALUE!", 2],
    ["COUNTIFS(S!A1,RAND(),RAND(),1,RAND(),1)", "#VALUE!", 1],
    ["SUMIFS(S!A1,S!A1,RAND(),RAND(),1,RAND(),1)", "#VALUE!", 1],
    ['IFERROR(COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),1,S!A1,RAND()),"E")', "E", 2],
    // A callback's name is a value held ahead of the call, so MAP's calls read as before.
    ["MAP({1;2},LAMBDA(v,COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),v)))", "#VALUE!", 2],
    ["MAP({1;2},LAMBDA(v,COUNTIFS(S!A1,RAND(),IF(RAND()<0.5,1/0,NA()),v)))", "#VALUE!", 2],
    ["COUNTIFS(S!A1,RAND(),IF(TRUE,NA(),RAND()),1,S!A1,RAND(),IF(TRUE,1/0,RAND()),1)", "#VALUE!", 2],
  ];
  it("keeps main's answer and draws", () => {
    assert.deepEqual(
      AS_BEFORE.map(([formula]) => measured(formula)),
      AS_BEFORE.map(([, value, draws]) => [value, draws]),
    );
  });
});

describe("a criterion drawn before the range", () => {
  // S!A1 holds the cell's first draw, cut to the places a criterion compares, so the criterion written back matches it
  // only if it is that draw.
  it("is written back as the number it drew", () => {
    const [first] = measured("RAND()");
    const drawnSheet = { name: "S", data: [[{ v: Math.trunc(Number(first) * COMPARED_SCALE) / COMPARED_SCALE }]] };
    assert.deepEqual(measuredOn(drawnSheet, "COUNTIFS(S!A1,RAND(),IF(RAND()<2,TRUE,0),TRUE)"), [1, 2]);
    assert.deepEqual(measuredOn(drawnSheet, "SUMIFS(S!A1,S!A1,RAND(),IF(RAND()<2,TRUE,0),TRUE)"), [drawnSheet.data[0]?.[0]?.v, 2]);
    assert.deepEqual(
      measuredOn(drawnSheet, "COUNTIFS(S!A1,RAND(),IF(RAND()<2,TRUE,0),TRUE)"),
      measuredOn(drawnSheet, "LET(a,RAND(),b,IF(RAND()<2,TRUE,0),COUNTIFS(S!A1,a,b,TRUE))"),
    );
    // Text with a quote in it and a negative number too small to write plainly, each matching only as settled.
    assert.deepEqual(measuredOn(drawnSheet, 'COUNTIFS(S!A1,RAND(),IF(RAND()<2,"a""b",1),"a""b")'), [1, 2]);
    assert.deepEqual(measuredOn(drawnSheet, 'COUNTIFS(S!A1,RAND(),IF(RAND()<2,0-1E-310,1),"<0")'), [1, 2]);
  });

  // S!A1 and S!A2 hold the first and second draws so cut, so the criteria match them only in written order.
  it("is written back at each earlier place in written order", () => {
    const drawn = [measured("RAND()")[0], measured("LET(a,RAND(),RAND())")[0]];
    const drawnSheet = { name: "S", data: drawn.map((draw) => [{ v: Math.trunc(Number(draw) * COMPARED_SCALE) / COMPARED_SCALE }]) };
    const formula = "COUNTIFS(S!A1,RAND(),S!A2,RAND(),IF(RAND()<2,1,0),1)";
    assert.deepEqual(measuredOn(drawnSheet, formula), [1, 3]);
    assert.deepEqual(measuredOn(drawnSheet, formula), measuredOn(drawnSheet, "LET(a,RAND(),b,RAND(),c,IF(RAND()<2,1,0),COUNTIFS(S!A1,a,S!A2,b,c,1))"));
  });
});
