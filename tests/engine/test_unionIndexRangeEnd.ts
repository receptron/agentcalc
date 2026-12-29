// A range ending at an INDEX over a union or a bracketed reference: the end is read as the area it picks, and where its
// position or area draws, drawn once (#871).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1:A4 hold 1 to 4, B1:B4 hold 10 to 40.
const STORED_ROWS = [1, 2, 3, 4].map((n) => [{ v: n }, { v: n * 10 }]);
const HIGH_FIRST = [0.9, 0.1];
const LOW_FIRST = [0.1, 0.9];

/** What `formula` answers in the cell below the stored rows while RAND answers `script`, and how many draws it took. */
const drawnAnswer = (formula: string, script: readonly number[]): { answer: CellValue; draws: number } =>
  withScriptedDraws(
    script,
    () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]] }])[0]?.data[4]?.[0] ?? null,
  );

/** What `template` answers with `{d}` written as the value `drawn` answers alone for `script`, and one draw. */
function decidedAnswer(template: string, drawn: string, script: readonly number[]): { answer: CellValue; draws: number } {
  const value = drawnAnswer(`=${drawn}`, script).answer;
  return { answer: drawnAnswer(template.replace("{d}", String(value)), []).answer, draws: 1 };
}

describe("a range ending at an INDEX over a union or a bracketed reference", () => {
  it("answers the issue's rows from one draw", () => {
    assert.deepEqual(drawnAnswer("=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)))", HIGH_FIRST), { answer: 6, draws: 1 });
    assert.deepEqual(drawnAnswer("=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())))", HIGH_FIRST), { answer: 10, draws: 1 });
    assert.deepEqual(drawnAnswer("=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())))", LOW_FIRST), { answer: 3, draws: 1 });
    assert.deepEqual(drawnAnswer("=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(1,2,RAND())))", HIGH_FIRST), { answer: 6, draws: 0 });
  });

  it("reads a constant end as the area it picks", () => {
    const rows: readonly (readonly [string, CellValue])[] = [
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,2))", 10],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1))", 3],
      ["=SUM(A1:INDEX((A1:A4),0))", 10],
      ["=SUM(INDEX((A1:A2,A3:A4),0,1,1):A3)", 6],
      ["=SUM(A1:INDEX((A1:B2,A3:B4),0,0,2))", 110],
      // A cell drawing nothing reads its end over the references its choices name.
      ["=SUM(A1:INDEX((A1:IF(1,A4,T!A2),B1:B4),0))", 10],
      ["=SUM(A1:INDEX((A1:A4),0*SUM(A1:IF(1,A2,{1;2}))))", 10],
    ];
    rows.forEach(([formula, answer]) => assert.deepEqual(drawnAnswer(formula, []), { answer, draws: 0 }, formula));
  });

  it("draws once and answers as the drawn value written, over readers, bases, positions and draw orders", () => {
    const ends = [
      ["INDEX((A1:A2,A3:A4),1,1,{d})", "IF(RAND()<0.5,1,2)"],
      ["INDEX((A1:A2,A3:A4),0,1,{d})", "1+INT(2*RAND())"],
      ["INDEX((A1:A2,A3:A4),2,1,{d})", "1+INT(2*RAND())"],
      ["INDEX((A1:B2,A3:B4),0,0,{d})", "IF(RAND()<0.5,1,2)"],
      ["INDEX((A1:A4),{d})", "INT(4*RAND())"],
      ["INDEX((A1:B4),{d},2)", "1+INT(4*RAND())"],
    ];
    const readers = ["SUM(A1:{i})", "AVERAGE(A1:{i})", "MAX({i}:A4)", "COUNT(A1:{i},A1)", "SUM(A1,A1:{i})", "ROWS(A1:{i})+1"];
    const cases: (readonly [string, string])[] = ends.flatMap(([end = "", drawn = ""]) =>
      readers.map((reader): readonly [string, string] => [`=${reader.replace("{i}", end)}`, drawn]),
    );
    cases.forEach(([template, drawn]) =>
      [HIGH_FIRST, LOW_FIRST, [0.6, 0.2], [0.3, 0.7]].forEach((script) =>
        assert.deepEqual(drawnAnswer(template.replace("{d}", drawn), script), decidedAnswer(template, drawn, script), `${template} ${drawn} ${script.join()}`),
      ),
    );
  });
});

describe("a union or bracketed range end among other draws", () => {
  it("takes no draw out of its turn", () => {
    const drawnEnd = "A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND()))";
    // Beside another draw the end is read in its turn (#823): LOW_FIRST, then HIGH_FIRST.
    const besideOtherDraws: readonly (readonly [string, CellValue, CellValue])[] = [
      [`=SUM(RAND(),${drawnEnd})`, 10.1, 3.9],
      [`=SUM(${drawnEnd},RAND())`, 3.9, 10.1],
      [`=SUM(${drawnEnd},A1:INDEX(A1:A4,1+INT(3*RAND())))`, 9, 11],
      [`=SUM(${drawnEnd})+RAND()`, 3.9, 10.1],
      [`=RAND()+SUM(${drawnEnd})`, 10.1, 3.9],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())+INT(RAND())))", 3, 10],
    ];
    besideOtherDraws.forEach(([formula, low, high]) => {
      assert.deepEqual(drawnAnswer(formula, LOW_FIRST), { answer: low, draws: 2 }, formula);
      assert.deepEqual(drawnAnswer(formula, HIGH_FIRST), { answer: high, draws: 2 }, formula);
    });
  });

  it("keeps the reading as before beside a drawing reference call that ends no chain", () => {
    const formula = "=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())),OFFSET(A1,INT(2*RAND()),0))";
    assert.deepEqual(drawnAnswer(formula, LOW_FIRST), { answer: "#VALUE!", draws: 4 });
    assert.deepEqual(drawnAnswer(formula, HIGH_FIRST), { answer: "#VALUE!", draws: 4 });
  });

  it("takes a choice's draw before a later sibling's, in written order", () => {
    const formula = "=SUM(A1:INDEX((A1:A4),IF(RAND()<1,0,1)),RAND())";
    assert.deepEqual(drawnAnswer(formula, HIGH_FIRST), { answer: 10.1, draws: 2 });
    assert.deepEqual(drawnAnswer(formula, LOW_FIRST), { answer: 10.9, draws: 2 });
  });

  it("reads a range end in its turn where a nested range end has drawn", () => {
    const rows: readonly (readonly [string, CellValue, number])[] = [
      ["=RAND()+SUM(A1:INDEX((A1:A4),0*SUM(A1:INDEX(A1:A4,1+0*RAND()))))", 10.9, 2],
      ["=RAND()+SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+0*SUM(A1:INDEX(A1:A4,1+INT(RAND())))))", 3.9, 2],
      ["=RAND()+SUM(A1:INDEX((A1:A4),0*SUM(A1:INDEX(A1:A4,1+INT(RAND())+INT(RAND())))))", 10.9, 3],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+0*SUM(A1:INDEX(A1:A4,1+INT(RAND())))))+RAND()", 3.1, 2],
    ];
    rows.forEach(([formula, answer, draws]) => assert.deepEqual(drawnAnswer(formula, [0.9, 0.1, 0.6]), { answer, draws }, formula));
  });

  it("keeps main's reading where an INDEX picks from a range chain", () => {
    const formula = "=RAND()+SUM(A1:INDEX((A1:INDEX(A1:A4,1+INT(3*RAND()))),0))";
    assert.deepEqual(drawnAnswer(formula, [0.9, 0.1, 0.6]), { answer: "#VALUE!", draws: 2 });
  });
});
