// A range chain ending at an INDEX, OFFSET or INDIRECT whose position, area or text is drawn is read in its turn as
// the reference it names: it answers as the same formula with each drawn decision written as its value, drawing each
// draw once in written order (#823).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { rangeChainCallEnds } from "../../src/engine/rangeChainCallEnds.ts";
import { readsInTurn } from "../../src/engine/rangeChainReadAhead.ts";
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

// Top-level aggregates reading each argument once, in written order: the one shape read in turn.
const READERS = ["SUM(#)", "COUNTA(#)", "COUNT(#)", "PRODUCT(#)", "MAX(#)", "MIN(#)", "AVERAGE(#)", "SUM(#)+1", "1+SUM(#)", "SUM(#,#)", "COUNTA(#,A1:A4)"];

describe("a range chain ending at a drawn reference call (#823)", () => {
  it("answers as the formula with each drawn decision written as its value, for every in-order aggregate and chain", () => {
    CHAINS.forEach((chain) => READERS.forEach((reader) => assertReadAsDecided(`=${reader.replaceAll("#", chain)}`)));
  });

  it("reads blanks, a formula's empty text and numeric text as the decided range does", () => {
    ["COUNTA(#)", "COUNT(#)", "SUM(#)", "AVERAGE(#)"].forEach((reader) =>
      assertReadAsDecided(`=${reader.replaceAll("#", "A1:INDEX(A1:A4,IF(RAND()<0.5,2,4))")}`, MIXED),
    );
  });

  it("draws nothing for a branch left unread", () => {
    assert.deepEqual(answerOf("=IF(FALSE,SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))),42)", [0.9]), { answer: 42, draws: 0 });
  });

  it("keeps a failed end's error, drawing no later end after it", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [0.9]), { answer: "#REF!", draws: 1 });
    assert.deepEqual(answerOf("=COUNTA(INDEX(A1:A4,9):INDEX(A1:A4,1+INT(2*RAND())))", [0.9]), { answer: 1, draws: 0 });
    assert.deepEqual(answerOf("=SUM(Missing!A1,A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", [0.9]), { answer: "#REF!", draws: 0 });
  });

  it("takes an INDEX end's drawn row before its drawn area, in written order", () => {
    const formula = "=SUM(A1:INDEX((A1:A2,A3:A4),IF(RAND()<0.5,1,2),1,IF(RAND()<0.5,1,2)))";
    assert.deepEqual(answerOf(formula, [0.9, 0.1]), { answer: 3, draws: 2 });
    assert.deepEqual(answerOf(formula, [0.1, 0.9]), { answer: 6, draws: 2 });
  });
});

const chosen = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
const SCRIPT = [0.9, 0.1, 0.6, 0.2];

describe("a formula outside the shape read in turn (#823)", () => {
  // Each answer and draw count is main's, measured beside this tree: the formula reads as it did.
  it("reads as before: other readers, other draws, nested aggregates, and ends written with anything but plain positions", () => {
    const rows: readonly (readonly [string, CellValue, number])[] = [
      [`=COUNTIF(${chosen},">1")`, 0, 0],
      [`=SUMIF(${chosen},">1")`, 0, 0],
      [`=SUMPRODUCT(${chosen})`, "#VALUE!", 1],
      [`=CONCAT(${chosen})`, "#VALUE!", 1],
      [`=TEXTJOIN(",",TRUE,${chosen})`, "#VALUE!", 1],
      [`=MATCH(3,${chosen},0)`, "#VALUE!", 1],
      [`=SUBTOTAL(9,${chosen})`, "#VALUE!", 1],
      [`=SUM(SORT(${chosen}))`, "#VALUE!", 1],
      [`=SUM(RAND(),${chosen})`, 1.9, 2],
      [`=SUM(${chosen},RAND())`, 6.1, 2],
      [`=SUM(${chosen})+RAND()`, "#VALUE!", 1],
      [`=IF(TRUE,SUM(${chosen}),42)`, "#VALUE!", 1],
      [`=IFERROR(SUM(${chosen}),RAND())`, 0.1, 2],
      [`=SUM(${chosen},IF(RAND()<0.5,10,20))`, "#VALUE!", 2],
      [`=COUNTA(IFERROR(SUM(${chosen}),0))+RAND()`, 1.1, 2],
      ['=SUM(INDIRECT("Missing!A2"):INDEX(A1:A4,IF(RAND()<0.5,1,3)))', "#REF!", 0],
      ['=IFERROR(SUM(INDIRECT("Missing!A2"):INDEX(A1:A4,IF(RAND()<0.5,1,3))),RAND())', 0.9, 1],
      ['=SUM(A1:INDEX(A1:A4,SUMIF(A1:A4,">"&RAND(),A1:A4*RAND())))', "#REF!", 2],
      ["=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,A1,3)))", "#VALUE!", 1],
      ["=SUM(A1:INDEX(OFFSET(A1:A4,INT(2*RAND()),0),2))", "#VALUE!", 1],
      [`=SUM(${chosen})+SUM(${chosen})`, "#VALUE!", 1],
      [`=SUM(ABS(${chosen}))`, 1, 2],
      [`=SUM((${chosen},A1))`, "#VALUE!", 1],
      [`=COUNTA(${chosen},A1:TRIMRANGE(A1:A4))`, 2, 1],
      [`=COUNTA(A1:TRIMRANGE(A1:A4),${chosen})`, 2, 1],
      [`=SUM(${chosen},A1:TRIMRANGE(A1:A4))`, "#VALUE!", 1],
      [`=SUM(${chosen},A1:INDEX(OFFSET(A1,0,0,4),3))+1`, "#VALUE!", 1],
      [`=SUM(${chosen})+LAMBDA(x,x)(1)`, "#VALUE!", 1],
      [`=COUNTA(${chosen},LAMBDA(x,x)(1))+1`, 3, 1],
      [`=COUNTA(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)+0*{1;2}),${chosen})`, 2, 3],
      [`=COUNTA(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)+0*{1}),${chosen})`, 2, 2],
      [`=COUNTA(${chosen},A1:IF(TRUE,OFFSET(A1,2,0),A2))`, 2, 1],
      [`=COUNTA(A1:IF(TRUE,OFFSET(A1,2,0),A2),${chosen})`, 2, 1],
      [`=SUM(${chosen},A1:IF(TRUE,OFFSET(A1,2,0),A2))`, "#VALUE!", 1],
      [`=SUM(A1:IF(TRUE,INDIRECT("A3"),A2),${chosen})`, "#VALUE!", 1],
      [`=SUM(${chosen},IF(TRUE,A1:OFFSET(A1,2,0),A1))`, "#VALUE!", 1],
      [`=SUM(${chosen},CHOOSE(1,A1:INDEX(A1:A4,2)))`, "#VALUE!", 1],
      [`=SUM(${chosen},OFFSET(A1,COUNT(A1:INDEX(OFFSET(A2,0,0),1)),0))`, "#VALUE!", 1],
      [`=SUM(OFFSET(A1,COUNT(A1:INDEX(OFFSET(A2,0,0),1)),0),${chosen})`, "#VALUE!", 1],
      [`=SUM(${chosen},INDEX(A1:A4,COUNT(A1:INDEX(OFFSET(A2,0,0),1))))`, "#VALUE!", 1],
      [`=SUM(${chosen},A1:OFFSET(A1,COUNT(A1:INDEX(OFFSET(A2,0,0),1)),0))`, "#VALUE!", 1],
      [`=SUM(${chosen},(A1,OFFSET(A2,0,0)))`, "#VALUE!", 1],
      [`=SUM((A1,OFFSET(A2,0,0)),${chosen})`, "#VALUE!", 1],
      [`=COUNTA(${chosen},(A1,OFFSET(A2,0,0)))`, 2, 1],
      [`=COUNTA(${chosen},(A1,INDIRECT("A2")))`, 2, 1],
      [`=COUNTA(${chosen},(A1,TRIMRANGE(A1:A4)))`, 2, 1],
      [`=SUM(${chosen},OFFSET(IF(TRUE,A2,A3),0,0))`, "#VALUE!", 1],
    ];
    rows.forEach(([formula, answer, draws]) => assert.deepEqual(answerOf(formula, SCRIPT), { answer, draws }, formula));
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

describe("readsInTurn", () => {
  /** The starts of the calls of `formula` left for their reader. */
  const leftIn = (formula: string): number[] => {
    const inTurn = readsInTurn(formula);
    return [...formula.matchAll(/(?:INDEX|OFFSET|INDIRECT|TRIMRANGE)\(/g)].map(({ index }) => index).filter((start) => inTurn(start));
  };
  const starts = (formula: string, ...pieces: string[]): number[] => pieces.map((piece) => formula.indexOf(piece));

  it("leaves the ends of drawing chains written as whole arguments of a top-level in-order aggregate", () => {
    const chain = "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))";
    assert.deepEqual(leftIn(chain), starts(chain, "INDEX("));
    const two = "=COUNTA(INDEX(A1:A4,9):INDEX(A1:A4,1+INT(3*RAND())),A1:OFFSET(A1,INT(2*RAND()),0))";
    assert.deepEqual(leftIn(two), starts(two, "INDEX(", "INDEX(A1:A4,1", "OFFSET("));
    ["=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+1", "=2*MAX(A1:INDEX(A1:A4,IFERROR(1/(RAND()<0.5),3)))", '=PRODUCT(A1:INDIRECT(IF(RAND()<0.5,"A1","A3")))'].forEach(
      (formula) => assert.equal(leftIn(formula).length, 1, formula),
    );
  });

  it("leaves nothing in any other formula", () => {
    [
      "=SUM(A1:INDEX(A1:A4,3))",
      "=RAND()+SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=SUM(RAND(),A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),IF(RAND()<0.5,10,20))",
      "=IF(TRUE,SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))),0)",
      "=(SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))))",
      "=COUNTA(IFERROR(SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))),0))",
      '=COUNTIF(A1:INDEX(A1:A4,1+INT(3*RAND())),">1")',
      "=SUMPRODUCT(A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=CONCAT(A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=SUM((A1:INDEX(A1:A4,1+INT(3*RAND())),A1))",
      "=SUM(ABS(A1:INDEX(A1:A4,1+INT(3*RAND()))))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),COUNTA(A1:INDEX(A1:A4,1+INT(3*RAND()))))",
      '=SUM(A1:INDEX(A1:A4,SUMIF(A1:A4,">"&RAND(),A1:A4*RAND())))',
      "=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,A1,3)))",
      "=SUM(A1:INDEX(A1:A4,MATCH(RAND(),A1:A4)))",
      "=SUM(A1:INDEX(OFFSET(A1:A4,INT(2*RAND()),0),2))",
      "=SUM(X:INDEX(A1:A4,1+INT(3*RAND())))",
      "=COUNTA(A1:INDEX(A1:A4,1+INT(3*RAND())),A1:TRIMRANGE(A1:A4))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+LAMBDA(x,x)(1)",
      "=COUNTA(A1:INDEX(A1:A4,1+INT(3*RAND())),A1:IF(TRUE,OFFSET(A1,2,0),A2))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),OFFSET(A1,1,0))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),(A1,A2))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),A1:IF(TRUE,A2,A3))",
      "=PRODUCT(A1:INDEX(A1:A4,1+INT(3*RAND())),TRIMRANGE(A1:A4))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())+0*{1}))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+INDEX(A1:A4,2)",
      "",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())",
    ].forEach((formula) => assert.deepEqual(leftIn(formula), [], formula));
  });
});
