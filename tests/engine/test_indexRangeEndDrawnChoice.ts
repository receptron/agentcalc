// A range ending at an INDEX whose position or area is a drawn choice is read by the aggregates as the reference the
// drawn decision picks, drawn once, as the same range with the decision written as its value is (#823).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { READS_INDEX_ENDS } from "../../src/engine/indexRangeEnds.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const [HIGH, LOW] = [0.9, 0.1];
const NUMBERS = [1, 2, 3, 4];
// A number, a blank cell, a formula's "", numeric text and a number: the aggregates read each otherwise.
const MIXED: readonly (string | number | null)[] = [1, null, '=""', "7", 5];

/** The answer of `formula` beside a column holding `column`, `RAND()` answering `draws` in turn, and the draws taken. */
function answerOf(formula: string, draws: readonly number[], column: readonly (string | number | null)[] = NUMBERS): { answer: CellValue; draws: number } {
  const data = column.map((v, row) => [{ v }, { v: row === 0 ? formula : null }]);
  return withScriptedDraws(draws, () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[1] ?? null);
}

describe("a range ending at an INDEX picked by a drawn choice (#823)", () => {
  it("answers the issue's examples, each drawing once", () => {
    const cases: readonly (readonly [string, CellValue])[] = [
      ["=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", 6],
      ["=COUNTA(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", 3],
      ["=SUM(A1:INDEX(A1:A4,IF(RAND()<2,3,1)))", 6],
      ["=SUM(A1:INDEX(A1:A4,CHOOSE(1+INT(2*RAND()),1,3)))", 6],
      ["=SUM(A1:INDEX(A1:A4,IFERROR(1/(RAND()<0.5),3)))", 6],
    ];
    cases.forEach(([formula, answer]) => assert.deepEqual(answerOf(formula, [HIGH, LOW]), { answer, draws: 1 }, formula));
  });

  it("reads the other branch when the draw decides the other way", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", [LOW, HIGH]), { answer: 1, draws: 1 });
  });

  it("answers as the range with the decision written as its value, for every reader of range values", () => {
    const after: Readonly<Record<string, string>> = { LARGE: ",2", SMALL: ",2", TRIMMEAN: ",0.4" };
    const tail = (reader: string): string => after[reader] ?? (reader.startsWith("PERCENTILE") ? ",0.5" : reader.startsWith("QUARTILE") ? ",1" : "");
    const picks: readonly (readonly [number, number])[] = [
      [HIGH, 3],
      [LOW, 5],
    ];
    [...READS_INDEX_ENDS].forEach((reader) =>
      picks.forEach(([draw, row]) => {
        const drawn = answerOf(`=${reader}(A1:INDEX(A1:A5,IF(RAND()<0.5,5,3))${tail(reader)})`, [draw], MIXED);
        const written = answerOf(`=${reader}(A1:INDEX(A1:A5,${row})${tail(reader)})`, [], MIXED);
        assert.deepEqual(drawn, { answer: written.answer, draws: 1 }, `${reader} at row ${row}`);
      }),
    );
  });

  it("takes each draw in its written turn", () => {
    const range = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
    assert.deepEqual(answerOf(`=SUM(RAND(),${range})`, [HIGH, LOW]), { answer: 1.9, draws: 2 });
    assert.deepEqual(answerOf(`=SUM(${range},RAND())`, [HIGH, LOW]), { answer: 6.1, draws: 2 });
    assert.deepEqual(answerOf(`=SUM(${range},${range})`, [HIGH, LOW]), { answer: 7, draws: 2 });
    // Two ends that each draw are left as on main: which draws first is the evaluator's own order to settle.
    assert.deepEqual(answerOf("=SUM(INDEX(A1:A4,IF(RAND()<0.5,1,2)):INDEX(A1:A4,IF(RAND()<0.5,3,4)))", [HIGH, LOW]), { answer: "#VALUE!", draws: 2 });
  });

  it("keeps a failed pick's error as the written pick has it", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [HIGH]), { answer: "#REF!", draws: 1 });
    assert.deepEqual(answerOf("=COUNTA(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [HIGH]), { answer: 1, draws: 1 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1/0,1)))", [LOW]), { answer: "#DIV/0!", draws: 1 });
  });
});

describe("an INDEX range end read as the evaluator reads the written pick (#823)", () => {
  it("bounds the chain as the written pick's chain is", () => {
    const twoColumns = (formula: string, draws: readonly number[]): { answer: CellValue; draws: number } => {
      const data = NUMBERS.map((v, row) => [{ v }, { v: v * 10 }, { v: row === 0 ? formula : null }]);
      return withScriptedDraws(draws, () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[2] ?? null);
    };
    const cases: readonly (readonly [string, string])[] = [
      ["=COUNTA(A1:INDEX(A1:A4,IF(RAND()<0.5,1,0)))", "=COUNTA(A1:INDEX(A1:A4,0))"],
      ["=SUM(A1:INDEX(A1:B4,IF(RAND()<0.5,1,3)):B2)", "=SUM(A1:INDEX(A1:B4,3):B2)"],
    ];
    cases.forEach(([drawn, written]) => assert.deepEqual(twoColumns(drawn, [HIGH]), { answer: twoColumns(written, []).answer, draws: 1 }, drawn));
  });

  it("leaves an end picking from a whole column or row read as before", () => {
    assert.deepEqual(answerOf("=COUNTA(A1:INDEX(Missing!A:A,1,1,IF(RAND()<1,1,1)))", [HIGH]), { answer: 1, draws: 1 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX((Missing!A:A,A1:A4),1,1,IF(RAND()<0.5,2,1)))", [HIGH]), { answer: "#REF!", draws: 1 });
  });

  it("reads the picked range wherever the reader reads its argument, drawing once", () => {
    const range = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
    const twoColumns = (formula: string, column: readonly (string | number)[]): { answer: CellValue; draws: number } => {
      const data = column.map((v, row) => [{ v }, { v: (row + 1) * 10 }, { v: row === 0 ? formula : null }]);
      return withScriptedDraws([HIGH, LOW], () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[2] ?? null);
    };
    assert.deepEqual(twoColumns(`=TREND(B1:B4,A1:A4,${range})`, NUMBERS), { answer: 10, draws: 1 });
    assert.deepEqual(twoColumns(`=LARGE(${range},2)`, NUMBERS), { answer: 2, draws: 1 });
    const spilled = withScriptedDraws(
      [HIGH, LOW],
      () =>
        new SpreadsheetEngine().calculateWorkbook([
          { name: "S", data: NUMBERS.map((v, row) => [{ v }, { v: row === 0 ? `=LARGE(${range},{1;2})` : null }]) },
        ])[0]?.data ?? [],
    );
    assert.deepEqual([spilled.answer[0]?.[1], spilled.answer[1]?.[1], spilled.draws], [3, 2, 1]);
    assert.deepEqual(twoColumns(`=AVERAGEA(${range})`, [1, '=""', 3, 4]), { answer: 4 / 3, draws: 1 });
    assert.deepEqual(twoColumns(`=MINA(${range})`, [1, '=""', 3, 4]), { answer: 0, draws: 1 });
    assert.deepEqual(twoColumns(`=LARGE(${range},NA())`, [1, "=1/0", 3, 4]), { answer: "#N/A", draws: 1 });
  });

  it("reads every listed reader, and only those", () => {
    const listed = [
      ["SUM", "PRODUCT", "SUMSQ", "COUNT", "COUNTA", "AVERAGE", "AVERAGEA", "MIN", "MINA", "MAX", "MAXA", "MEDIAN", "MODE"],
      ["MODE.SNGL", "STDEV", "STDEV.S", "STDEV.P", "STDEVA", "STDEVP", "STDEVPA", "VAR", "VAR.S", "VAR.P", "VARA", "VARP"],
      ["VARPA", "DEVSQ", "AVEDEV", "GEOMEAN", "HARMEAN", "KURT", "SKEW", "SKEW.P", "LARGE", "SMALL", "PERCENTILE"],
      ["PERCENTILE.INC", "PERCENTILE.EXC", "QUARTILE", "QUARTILE.INC", "QUARTILE.EXC", "TRIMMEAN"],
    ].flat();
    assert.deepEqual([...READS_INDEX_ENDS].sort(), listed.sort());
  });

  it("leaves the call as before where an argument names a missing sheet or an earlier one draws", () => {
    const range = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
    assert.deepEqual(answerOf(`=IFERROR(SUM(Missing!A1,${range}),RAND())`, [HIGH, LOW]), { answer: HIGH, draws: 1 });
    assert.deepEqual(answerOf(`=SUM(A1:INDEX(A1:A4,IF(TRUE,1,1)),RAND(),OFFSET(A1,INT(2*RAND()),0))`, [LOW, 0.8]), { answer: 3.1, draws: 2 });
    assert.deepEqual(answerOf(`=SUM(A1:INDEX(A1:A4,IF(TRUE,1,1)),RAND(),A2:INDEX(A1:A4,1+INT(2*RAND())))`, [LOW, 0.8]), { answer: 3.1, draws: 2 });
    assert.deepEqual(answerOf("=SUM(INDEX(A1:A4,1+INT(2*RAND())):INDEX(A1:A4,2-INT(2*RAND())),IF(TRUE,0,0))", [HIGH, LOW]), { answer: 1, draws: 2 });
  });
});

describe("an INDEX range end left as before (#823)", () => {
  it("leaves a chain naming a sheet or a union, with two INDEX ends, or a nested reference call beside a draw as before", () => {
    const failed = "INDEX(A1:A4,9):INDEX(A1:A4,1+INT(2*RAND()))";
    const range = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
    const cases: readonly (readonly [string, readonly number[], CellValue, number])[] = [
      ["=COUNTA(Missing!A1:INDEX(Missing!A1:A4,IF(RAND()<0.5,1,3)))", [HIGH], 1, 1],
      ["=SUM(S!A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", [HIGH], "#VALUE!", 1],
      ["=SUM(INDEX(A1:A4,IF(RAND()<0.5,1,3)):INDEX(S!A1:A4,1))", [HIGH], "#VALUE!", 1],
      ["=SUM(A1:INDEX(A1:A4,SUM(A1:INDEX(A1:A4,1+INT(RAND()*2)))),IF(TRUE,0,0),RAND())", [HIGH, LOW], "#VALUE!", 2],
      [`=COUNTA(${failed},${range})`, [HIGH, LOW, 0.6, 0.2], 2, 2],
      [`=COUNTA(${failed})`, [HIGH], 1, 1],
      [`=IFERROR(SUM(LARGE(${failed},IF(TRUE,{1;2;3},0))),RAND())`, [HIGH, LOW, 0.6, 0.2], 0.2, 4],
      ["=COUNTA(INDEX(A1:A4,9):INDEX(A1:A4,IF(RAND()<0.5,1,3)))+RAND()", [HIGH, LOW], 1.9, 1],
      [`=COUNTA(${range},S!A1:INDEX(A1:A4,3))`, [HIGH], 2, 1],
      [`=COUNTA(A1:OFFSET(A1,2,0),${range})`, [HIGH], 2, 1],
      [`=SUM(LARGE(${range},{1;2}))`, [HIGH, LOW], "#VALUE!", 2],
      ["=SUM(LARGE(SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))),{1;1}))+RAND()", [HIGH, LOW, 0.6], "#VALUE!", 2],
      [`=PRODUCT(${range},TRIMRANGE(A1:A4))`, [HIGH], "#VALUE!", 1],
      [`=COUNTA((TRIMRANGE(A1:A4)),${range})`, [HIGH], 5, 1],
      [`=COUNTA(A1:OFFSET (A1,2,0),${range})`, [HIGH], 2, 1],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)))", [HIGH, LOW], "#VALUE!", 1],
      ["=SUM(INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4)", [LOW, HIGH], "#VALUE!", 1],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())))", [HIGH, LOW, 0.6], "#VALUE!", 3],
      ["=SUM(A1:INDEX((A1:A4),INT(RAND())))", [HIGH, LOW, 0.6], "#VALUE!", 3],
      ["=SUM(A1:INDEX(A1:A4,IF(RAND()<1,3,1),TRUE))", [HIGH], "#VALUE!", 1],
      ["=SUM(A1:INDEX(A1:A4,IF(RAND()<1,3,1),true))", [HIGH], "#VALUE!", 1],
      [`=COUNTA(${range},A1:INDEX((A1:A2,A3:A4),0))`, [HIGH], 2, 1],
      [`=COUNTA(A1:INDEX((A1:A2,A3:A4),0),${range})`, [HIGH], 2, 1],
      [`=COUNTA(${range},A1:INDEX((A1:A4),0))`, [HIGH], 2, 1],
      [`=SUM(${range},true)`, [HIGH], "#VALUE!", 1],
      [`=SUM(${range},A1:INDEX(A1:A4,IF(1,3,1),true))`, [HIGH], "#VALUE!", 1],
      [`=SUM(Missing!A1,${range})`, [HIGH], "#REF!", 0],
      [`=SUM(A1:INDEX(A1:A4,1/0,A1:INDEX(A1:A4,2)),${range})`, [HIGH], "#VALUE!", 1],
      [`=SUM(${range},A1:INDEX(A1:A4,1/0,A1:INDEX(A1:A4,2)))`, [HIGH], "#VALUE!", 1],
      ["=SUM(A1:INDEX(A1:A4,SUM(IF({TRUE;TRUE},IF(RAND()<0.5,1,2),1))))", [HIGH, LOW], "#VALUE!", 2],
      ["=SUM(LARGE(A1:INDEX(A1:A4,IF(RAND()<1,3,1)+SUM(MAP({1},{1},RANDBETWEEN))),{1;2}))", [HIGH, LOW, 0.6, 0.2], "#VALUE!", 4],
    ];
    cases.forEach(([formula, draws, answer, count]) => assert.deepEqual(answerOf(formula, draws), { answer, draws: count }, formula));
  });

  it("leaves an INDEX end in a position the reader lifts over as before, spilling as it did", () => {
    const data = NUMBERS.map((v, row) => [{ v }, { v: row === 0 ? "=LARGE(A1:A4,A1:A2:INDEX(A1:A4,IF(RAND()<1,9,1)))" : null }]);
    const spilled = withScriptedDraws([HIGH, LOW], () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data ?? []);
    assert.deepEqual([spilled.answer[0]?.[1], spilled.answer[1]?.[1], spilled.draws], ["#REF!", "#REF!", 1]);
  });

  it("draws a failing pick as the evaluator draws it", () => {
    const cases: readonly (readonly [string, CellValue, number])[] = [
      ['=IFERROR(SUM(A1:INDEX(A1:A4,"x",IF(RAND()<0.5,1,1))),RAND())', LOW, 2],
      ["=IFERROR(SUM(A1:INDEX((A1:A2,A3:A4),IF(RAND()<0.5,1,2),1,9)),RAND())", HIGH, 1],
      ["=IFERROR(SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,9))),RAND())", LOW, 2],
    ];
    cases.forEach(([formula, answer, count]) => assert.deepEqual(answerOf(formula, [HIGH, LOW]), { answer, draws: count }, formula));
  });
});
