// A range ending at an INDEX whose position or area is a drawn choice is read by the aggregates as the reference the
// drawn decision picks, drawn once, as the same range with the decision written as its value is (#823).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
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
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)))", 6],
      ["=SUM(INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4)", 7],
    ];
    cases.forEach(([formula, answer]) => assert.deepEqual(answerOf(formula, [HIGH, LOW]), { answer, draws: 1 }, formula));
  });

  it("reads the other branch when the draw decides the other way", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1,3)))", [LOW, HIGH]), { answer: 1, draws: 1 });
    assert.deepEqual(answerOf("=SUM(INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4)", [LOW, HIGH]), { answer: 10, draws: 1 });
  });

  it("answers as the range with the decision written as its value, for every aggregate reading the cells", () => {
    const readers = ["SUM", "COUNTA", "COUNT", "AVERAGE", "MIN", "MAX", "PRODUCT", "MEDIAN", "SUMSQ"];
    const picks: readonly (readonly [number, number])[] = [
      [HIGH, 3],
      [LOW, 5],
    ];
    readers.forEach((reader) =>
      picks.forEach(([draw, row]) => {
        const drawn = answerOf(`=${reader}(A1:INDEX(A1:A5,IF(RAND()<0.5,5,3)))`, [draw], MIXED);
        const written = answerOf(`=${reader}(A1:INDEX(A1:A5,${row}))`, [], MIXED);
        assert.deepEqual(drawn, { answer: written.answer, draws: 1 }, `${reader} at row ${row}`);
      }),
    );
  });

  it("takes each draw in its written turn", () => {
    const range = "A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))";
    assert.deepEqual(answerOf(`=SUM(RAND(),${range})`, [HIGH, LOW]), { answer: 1.9, draws: 2 });
    assert.deepEqual(answerOf(`=SUM(${range},RAND())`, [HIGH, LOW]), { answer: 6.1, draws: 2 });
    assert.deepEqual(answerOf(`=SUM(${range},${range})`, [HIGH, LOW]), { answer: 7, draws: 2 });
    assert.deepEqual(answerOf("=SUM(INDEX(A1:A4,IF(RAND()<0.5,1,2)):INDEX(A1:A4,IF(RAND()<0.5,3,4)))", [HIGH, LOW]), { answer: 5, draws: 2 });
  });

  it("keeps a failed pick's error as the written pick has it", () => {
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [HIGH]), { answer: "#REF!", draws: 1 });
    assert.deepEqual(answerOf("=COUNTA(A1:INDEX(A1:A4,IF(RAND()<0.5,9,9)))", [HIGH]), { answer: 1, draws: 1 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX(A1:A4,IF(RAND()<0.5,1/0,1)))", [LOW]), { answer: "#DIV/0!", draws: 1 });
    assert.deepEqual(answerOf("=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,3,1)))", [LOW]), { answer: "#REF!", draws: 1 });
  });

  it("answers #REF! for a missing sheet, as the written pick does", () => {
    const written = answerOf("=COUNTA(Missing!A1:INDEX(Missing!A1:A4,3))", []);
    assert.deepEqual(answerOf("=COUNTA(Missing!A1:INDEX(Missing!A1:A4,IF(RAND()<0.5,1,3)))", [HIGH]), { answer: written.answer, draws: 1 });
  });
});
