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

const picked = "A1:INDEX(A1:A4,1+INT(3*RAND()))";
const chosen = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
const offset = "OFFSET(A1,INT(3*RAND()),0)";
const SCRIPT = [0.9, 0.1, 0.6, 0.2];

/** Asserts each row's formula answers its answer under `SCRIPT`, drawing its count. */
const expectAnswers = (rows: readonly (readonly [string, CellValue, number])[]): void =>
  rows.forEach(([formula, answer, draws]) => assert.deepEqual(answerOf(formula, SCRIPT), { answer, draws }, formula));

describe("a formula a range chain read in turn shares with other readings (#823)", () => {
  it("reads a chain a call lifts over once, before the lift", () => {
    expectAnswers([
      [`=SUM(ABS(${picked}))+RAND()`, 6.1, 2],
      [`=SUM(INT(A1:${offset}))+RAND()`, 6.1, 2],
    ]);
  });

  it("keeps the read-ahead for a chain inside a union and for a drawing call no reader takes in turn", () => {
    expectAnswers([
      [`=SUM((${picked},A1))+RAND()`, 7.1, 2],
      [`=SUM((A1:${offset},A1))`, 7, 1],
      [`=SUM(${picked},FILTER(A1:A4,0,${offset}))`, 7, 2],
      [`=SUM(${picked},XLOOKUP(9,A1:A4,A1:A4,${offset}))`, 7, 2],
    ]);
  });

  it("keeps the reading as before beside a drawing reference call that ends no chain", () => {
    expectAnswers([
      [`=SUM(${picked},OFFSET(${offset},0,0))`, 7, 2],
      [`=SUM(${picked},OFFSET(A1,0,0,1,${offset}))`, 7, 2],
      [`=SUM(${picked},TRIMRANGE(A1:A4,INT(3*RAND())))`, 16, 2],
      [`=SUM(${picked},OFFSET(A1,INT(2*RAND()),0,${offset}))`, 8, 3],
      [`=SUM(${picked},INDEX((A1:A2,A3:A4),1+INT(2*RAND()),1,1+INT(2*RAND())))`, 8, 3],
      [`=SUM(${chosen},1+${offset})`, "#VALUE!", 2],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1+INT(2*RAND()),1,1+INT(2*RAND())):IF(TRUE,A1,A2))", 6, 2],
    ]);
  });

  it("keeps the reading as before where a draw is written before a chain its call may read out of order", () => {
    expectAnswers([
      [`=SUMIF(A1:A3,">"&RAND(),${picked})+RAND()`, 6.6, 3],
      [`=AVERAGEIF(A1:A3,">"&RAND(),${picked})+RAND()`, 2.6, 3],
      [`=MATCH(1+RAND(),${picked},1)`, 1, 2],
      ["=MATCH(1+RAND(),A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())),1)", "#VALUE!", 4],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())),IF(RAND()<0.5,A2,A1))", "#VALUE!", 3],
      ["=SUM(A1:INDEX(A1:A4,MATCH(1+RAND(),A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())),1)))", "#VALUE!", 5],
      [`=SUM(A1:INDEX(A1:A4,SUMIF(A1:A3,">"&RAND(),${picked})))`, "#REF!", 2],
      [`=SUM(${chosen})+SUM(CHOOSE(1+INT(2*RAND()),A1,A2))`, 3, 2],
      ['=SUMIF(A1:A4,"<"&SUM(A1:OFFSET(A1,INT(3*RAND()),0)),A1:A4*RAND())', 1, 2],
      ['=AVERAGEIF(A1:A4,"<"&SUM(A1:OFFSET(A1,INT(3*RAND()),0)),A1:A4*RAND())', 0.25, 2],
      [`=SUM(LARGE(${chosen},1+INT(A1:A2*RAND())))`, "#VALUE!", 4],
      ["=SUM(LARGE(A1:OFFSET(A1,INT(3*RAND()),0),1+INT(A1:A2*RAND())))", 5, 3],
    ]);
  });

  it("reads a chain in its turn where the call holding it is calculated with other text around it", () => {
    expectAnswers([
      [`=SUM(${chosen})+1`, 7, 1],
      [`=1+SUM(${chosen})`, 7, 1],
      [`=SUM(${chosen})*1`, 6, 1],
      [`=IF(TRUE,SUM(${chosen}),42)`, 6, 1],
      [`=IF(TRUE,${chosen},42)`, 1, 1],
      [`=SUM(${chosen},IF(RAND()<0.5,10,20))`, 16, 2],
      [`=IFERROR(SUM(${chosen}),RAND())`, 6, 1],
    ]);
  });

  it("reads a chain naming a missing sheet as #REF!", () => {
    expectAnswers([["=COUNTA(Missing!A1:INDEX(Missing!A1:A4,IF(RAND()<0.5,1,3)))", "#REF!", 1]]);
  });
});

describe("a formula whose range chains are read in turn (#823)", () => {
  it("reads a chain after an earlier draw as its reference whatever the call boundary read", () => {
    expectAnswers([
      [`=SUM(${chosen},RAND(),A1:INDEX(A1:A4,2))`, 9.1, 2],
      [`=SUM(${chosen},RAND(),A1:OFFSET(A1,2,0))`, 12.1, 2],
      [`=SUM(${chosen},RAND(),A1:INDEX((A1:A4),0))`, 16.1, 2],
    ]);
  });

  it("takes an INDEX end's drawn row before its drawn area, in written order", () => {
    const formula = "=SUM(A1:INDEX((A1:A2,A3:A4),IF(RAND()<0.5,1,2),1,IF(RAND()<0.5,1,2)))";
    assert.deepEqual(answerOf(formula, SCRIPT), { answer: 3, draws: 2 });
    assert.deepEqual(answerOf(formula, [0.1, 0.9]), { answer: 6, draws: 2 });
  });

  it("reads a chain whose end hands a drawing function on by name, or is written with a space before its bracket", () => {
    expectAnswers([
      ["=SUM(A1:INDEX(A1:A4,IF(TRUE,SUM(MAP({2},{2},RANDBETWEEN)),1)))+1", 4, 1],
      [`=COUNTA(A1:OFFSET (A1,2,0),${chosen})`, 6, 1],
      ['=SUM(A1:INDEX(A1:A4,IF("OFFSET ("="OFFSET(",1,3)+0*RAND()))+1', 7, 1],
    ]);
  });

  it("leaves a range ending at a choice's pick as before", () => {
    expectAnswers([['=SUM(A1:IF(TRUE,INDIRECT(IF(RAND()<0.5,"A1","A3")),A1)+1)', "#VALUE!", 1]]);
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
  /** The calls of `formula` left for their reader, as written from their start to their name's end. */
  const leftIn = (formula: string): string[] => {
    const inTurn = readsInTurn(formula);
    return [...formula.matchAll(/(?:INDEX|OFFSET|INDIRECT|TRIMRANGE)\(/g)].filter(({ index }) => inTurn(index)).map(({ index }) => `${index}`);
  };
  const at = (formula: string, piece: string): string[] => [`${formula.indexOf(piece)}`];

  it("leaves the ends of drawing chains written as whole arguments of one call, read before any earlier draw", () => {
    const chain = "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))";
    assert.deepEqual(leftIn(chain), at(chain, "INDEX("));
    const two = "=SUM(INDEX(A1:A4,9):INDEX(A1:A4,1+INT(3*RAND())),A1:OFFSET(A1,INT(2*RAND()),0))";
    assert.deepEqual(leftIn(two), [`${two.indexOf("INDEX(")}`, `${two.indexOf("INDEX(A1:A4,1")}`, `${two.indexOf("OFFSET(")}`]);
    [
      "=RAND()+SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=SUM(RAND(),A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=IF(TRUE,SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))),0)",
    ].forEach((formula) => assert.deepEqual(leftIn(formula), at(formula, "INDEX("), formula));
  });

  it("leaves nothing where no drawing chain is a whole argument read in its turn", () => {
    [
      "=SUM(A1:INDEX(A1:A4,3))",
      "=SUM(RAND(),A1:A4,OFFSET(A1,INT(2*RAND()),0))",
      "=SUM((A1:INDEX(A1:A4,1+INT(3*RAND())),A1))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+A1:INDEX(A1:A4,1+INT(3*RAND()))",
      "=IF(TRUE,A1:INDEX(A1:A4,1+INT(3*RAND())),0)",
      "=IF(RAND()<2,SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))),0)",
      '=SUMIF(A1:A3,">"&RAND(),A1:INDEX(A1:A4,1+INT(3*RAND())))',
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),COUNTA(A1:INDEX(A1:A4,1+INT(3*RAND()))))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),OFFSET(A1,INT(2*RAND()),0))",
      "=(RAND()+SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),IF(RAND()<0.5,A2,A1))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())))+SUM(CHOOSE(1+INT(2*RAND()),A1,A2))",
      "=SUM(A1:INDEX(A1:A4,SUM(A1:INDEX(A1:A4,1+INT(2*RAND())))))",
      '=SUMIF(A1:A4,"<"&SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))),A1:A4*RAND())',
      "=SUM(LARGE(A1:INDEX(A1:A4,1+INT(3*RAND())),1+INT(A1:A2*RAND())))",
      "=IFERROR(RAND()+SUM(A1:INDEX(A1:A4,1+INT(3*RAND()))),0)",
      "=SUM((A1:INDEX(A1:A4,1+INT(3*RAND())))*RAND())",
      "=SUM(ABS(A1:INDEX(A1:A4,1+INT(3*RAND()))))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),FILTER(A1:A4,0,OFFSET(A1,INT(3*RAND()),0)))",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())),1+OFFSET(A1,INT(2*RAND()),0))",
      "",
      "=SUM(A1:INDEX(A1:A4,1+INT(3*RAND())",
    ].forEach((formula) => assert.deepEqual(leftIn(formula), [], formula));
  });
});
