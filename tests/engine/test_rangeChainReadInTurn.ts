// A range chain ending at an INDEX, OFFSET or INDIRECT whose position, area or text is drawn is read in its turn as
// the reference it names: it answers as the same formula with each drawn decision written as its value, drawing each
// draw once in written order (#823).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { rangeChainCallEnds } from "../../src/engine/rangeChainCallEnds.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const NUMBERS: readonly (string | number | null)[] = [1, 2, 3, 4];
// A number, a blank cell, a formula's "", numeric text: the readers read each otherwise.
const MIXED: readonly (string | number | null)[] = [1, null, '=""', "7"];
const SCRIPTS: readonly (readonly number[])[] = [
  [0.1, 0.9, 0.6, 0.2],
  [0.9, 0.1, 0.2, 0.6],
  [0.9, 0.9, 0.9, 0.9],
  [0.1, 0.1, 0.1, 0.1],
];
const HALF = 0.5;
// A draw and the choice it decides, `IF(RAND()<0.5,low,high)`, or a draw alone.
const DRAW = /IF\(RAND\(\)<0\.5,([^,()]+),([^,()]+)\)|RAND\(\)/g;

/** The answer of `formula` beside a column holding `column`, `RAND()` answering `draws` in turn, and the draws taken. */
function answerOf(formula: string, draws: readonly number[], column: readonly (string | number | null)[] = NUMBERS): { answer: CellValue; draws: number } {
  const data = column.map((v, row) => [{ v }, { v: row === 0 ? formula : null }]);
  return withScriptedDraws(draws, () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[1] ?? null);
}

/** `formula` with each drawn choice written as the branch its draw picks, the draws taken in written order, and the draws
 *  left for the draws written alone; the number of draws written. */
function decided(formula: string, script: readonly number[]): { formula: string; left: number[]; count: number } {
  const left: number[] = [];
  const taken = { count: 0 };
  const written = formula.replace(DRAW, (whole: string, low: string | undefined, high: string | undefined) => {
    const draw = script[taken.count] ?? 0;
    taken.count += 1;
    if (low === undefined || high === undefined) left.push(draw);
    if (low === undefined || high === undefined) return whole;
    return draw < HALF ? low : high;
  });
  return { formula: written, left, count: taken.count };
}

/** Whether `formula` answers as its decided form under every script, drawing each written draw once. */
function assertReadAsDecided(formula: string, column: readonly (string | number | null)[] = NUMBERS): void {
  SCRIPTS.forEach((script) => {
    const oracle = decided(formula, script);
    const expected = { answer: answerOf(oracle.formula, oracle.left, column).answer, draws: oracle.count };
    assert.deepEqual(answerOf(formula, script, column), expected, `${formula} ${script.join()}`);
  });
}

const CHAINS = [
  "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))",
  "S!A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))",
  "INDEX(A1:A4,IF(RAND()<0.5,1,2)):INDEX(A1:A4,IF(RAND()<0.5,3,4))",
  "A1:OFFSET(A1,IF(RAND()<0.5,0,2),0)",
  'A1:INDIRECT(IF(RAND()<0.5,"A1","A3"))',
  "A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2))",
  "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4",
];

const READERS = [
  "SUM(#)",
  "COUNTA(#)",
  "COUNT(#)",
  "PRODUCT(#)",
  "MAX(#)",
  "CONCAT(#)",
  'TEXTJOIN(",",TRUE,#)',
  "SUMPRODUCT(#)",
  'COUNTIF(#,">1")',
  'SUMIF(#,">1")',
  "MATCH(3,#,0)",
  "ROWS(#)",
  "SUBTOTAL(9,#)",
  "SUM(SORT(#))",
  "SUM(#)+1",
  "SUM(RAND(),#)",
  "SUM(#,RAND())",
  "SUM(#,#)",
  "COUNTA(#,TRIMRANGE(A1:A4))",
  "COUNTA(#,IF(1,A1:A4,A1))",
  "SUM(#,IF(RAND()<0.5,10,20))",
  "IF(TRUE,SUM(#),42)",
];

describe("a range chain ending at a drawn reference call (#823)", () => {
  it("answers as the formula with each drawn decision written as its value, for every reader and chain", () => {
    CHAINS.forEach((chain) => READERS.forEach((reader) => assertReadAsDecided(`=${reader.replaceAll("#", chain)}`)));
  });

  it("reads blanks, a formula's empty text and numeric text as the decided range does", () => {
    ["COUNTA(#)", "COUNT(#)", "COUNTBLANK(#)", "SUM(#)", "AVERAGE(#)", "CONCAT(#)"].forEach((reader) =>
      assertReadAsDecided(`=${reader.replaceAll("#", "A1:INDEX(A1:A4,IF(RAND()<0.5,2,4))")}`, MIXED),
    );
  });

  it("takes a later drawing reference's draw after an earlier draw, in written order", () => {
    assertReadAsDecided("=SUM(RAND(),A1:A4,A1:INDEX((A1:A4),IF(RAND()<0.5,1,2)))");
    assertReadAsDecided("=SUM(RAND(),A1:A4,OFFSET(A1,IF(RAND()<0.5,0,1),0))");
    assert.deepEqual(answerOf("=SUM(RAND(),A1:A4,A1:INDEX((A1:A4),1+INT(2*RAND())))", [0.1, 0.9]), { answer: 13.1, draws: 2 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,1+INT(2*RAND())),OFFSET(A1,INT(2*RAND()),0))", [0.1, 0.9]), { answer: 3, draws: 2 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,1+INT(2*RAND())),OFFSET(A1,INT(2*RAND()),0))", [0.9, 0.1]), { answer: 4, draws: 2 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())))+RAND()", [0.1, 0.9]), { answer: 3.9, draws: 2 });
    assert.deepEqual(answerOf("=RAND()+SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())))", [0.1, 0.9]), { answer: 10.1, draws: 2 });
  });

  it("draws nothing for a branch left unread", () => {
    assert.deepEqual(answerOf("=IF(FALSE,SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))),42)", [0.9]), { answer: 42, draws: 0 });
    assert.deepEqual(answerOf('=IF(FALSE,COUNTIF(A1:OFFSET(A1,IF(RAND()<0.5,0,2),0),">1"),42)', [0.9]), { answer: 42, draws: 0 });
  });

  it("draws once per element where a lift evaluates the chain element by element", () => {
    assert.deepEqual(answerOf("=SUM(LARGE(SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))),{1;1}))", [0.1, 0.9]), { answer: 7, draws: 2 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,SUM(IF({TRUE;TRUE},IF(RAND()<0.5,1,2),1))))", [0.9, 0.1]), { answer: 6, draws: 2 });
  });

  it("keeps a failed end's error, drawing no later end after it", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [0.9]), { answer: "#REF!", draws: 1 });
    assert.deepEqual(answerOf("=COUNTA(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [0.9]), { answer: 1, draws: 1 });
    assert.deepEqual(answerOf("=COUNTA(INDEX(A1:A4,9):INDEX(A1:A4,1+INT(2*RAND())))", [0.9]), { answer: 1, draws: 0 });
    assert.deepEqual(answerOf("=SUM(Missing!A1,A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", [0.9]), { answer: "#REF!", draws: 0 });
    assert.deepEqual(answerOf("=IFERROR(SUM(Missing!A1,A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))),RAND())", [0.9, 0.1]), { answer: 0.9, draws: 1 });
    assert.deepEqual(answerOf("=COUNTA(Missing!A1:INDEX(Missing!A1:A4,IF(RAND()<0.5,1,3)))", [0.9]).answer, "#REF!");
  });

  it("leaves an INDEX lifting over array positions as before", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(3*RAND())),OFFSET(A1,INT(RAND()*2),0))", [0.9, 0.1, 0.1]).answer, "#REF!");
  });
});

describe("rangeChainCallEnds", () => {
  it("finds a whole chain ending at a reference call, its ends in written order", () => {
    assert.deepEqual(rangeChainCallEnds("A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))"), [
      { text: "A1", call: null },
      { text: "INDEX(A1:A4,IF(RAND()<0.5,1,3))", call: "INDEX" },
    ]);
    assert.deepEqual(
      rangeChainCallEnds("S!A1:OFFSET(A1,1,0)")?.map(({ call }) => call),
      [null, "OFFSET"],
    );
    assert.deepEqual(
      rangeChainCallEnds('INDEX(A1:A4,2):indirect("A3")')?.map(({ call }) => call),
      ["INDEX", "INDIRECT"],
    );
  });

  it("refuses anything else", () => {
    const refused = [
      "",
      "A1:A3",
      "INDEX(A1:A4,2)",
      "A1:INDEX(A1:A4,2)+1",
      "A1:IF(RAND()<0.5,A1,A3)",
      "A1:INDEX({1;2;3},2)",
      "A1:INDEX(A1:A4,{1;2})",
      "A1:OFFSET(A1,{0;1},0)",
      "A1:SUM(A1:A2)",
      "A1:5",
      "A1:(1/0)",
      "A1:INDEX(A:A,3)",
      "SUM(A1:INDEX(A1:A4,2))",
    ];
    refused.forEach((text) => assert.equal(rangeChainCallEnds(text), null, text));
  });
});
