// A drawing IFERROR or IFNA beside ':' whose first argument picks a cell passes that cell, as its LET form and the
// formula with the picked cell written in place do, in written draw order (#VALUE! before, #989); a first that may
// answer a reference otherwise is read as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1:A3 = 1, 2, 3; the formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [2], [3]];
// One draw past one half, so the pick takes its last arm; one below, so it takes its first.
const LATE = [0.7, 0.2];
const EARLY = [0.3, 0.8];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below ROWS while RAND answers `script`, and how many draws it took. */
const drawn = (script: readonly number[], formula: string): { answer: CellValue; draws: number } =>
  withScriptedDraws(script, () => shown(valueBelow(ROWS, formula)));

/** `formula` answers and draws as `expected` does under `script`. */
function expectSame(script: readonly number[], formula: string, expected: string): void {
  assert.deepEqual(drawn(script, formula), drawn(script, expected), `${formula} under ${script.join(",")}`);
}

describe("a drawing catcher beside ':' whose first argument picks a cell", () => {
  it("answers the issue's formulas as their LET forms", () => {
    [LATE, EARLY].forEach((script) => {
      expectSame(script, "=SUM(IFERROR(IF(RAND()<0.5,1/0,A1),A1):A3)", "=LET(d,IFERROR(IF(RAND()<0.5,1/0,A1),A1),SUM(d:A3))");
      expectSame(script, "=SUM(IFNA(IF(RAND()<0.5,NA(),A1),A1):A3)", "=LET(d,IFNA(IF(RAND()<0.5,NA(),A1),A1),SUM(d:A3))");
    });
    assert.deepEqual(drawn(LATE, "=SUM(IFERROR(IF(RAND()<0.5,1/0,A1),A1):A3)"), { answer: 6, draws: 1 });
  });

  it("passes the picked cell, or the fallback where the call catches the pick, either side of ':'", () => {
    const pairs: [string, string, string][] = [
      ["=SUM(IFERROR(IF(RAND()<0.5,1/0,A2),A1):A3)", "=SUM(A2:A3)", "=SUM(A1:A3)"],
      ["=SUM(A1:IFERROR(IF(RAND()<0.5,1/0,A2),A3))", "=SUM(A1:A2)", "=SUM(A1:A3)"],
      ["=ROWS(IFNA(IF(RAND()<0.5,NA(),A2),A1):A3)", "=ROWS(A2:A3)", "=ROWS(A1:A3)"],
      ["=SUM(IFERROR(IF(RAND() < 0.5,1/0,(A2)),A1):A3)", "=SUM(A2:A3)", "=SUM(A1:A3)"],
      ["=SUM(IFERROR(IF(RAND()>=0.5,A2,1/0),A1):A3)", "=SUM(A2:A3)", "=SUM(A1:A3)"],
    ];
    pairs.forEach(([formula, late, early]) => {
      assert.deepEqual(drawn(LATE, formula), { ...drawn(LATE, late), draws: 1 }, formula);
      assert.deepEqual(drawn(EARLY, formula), { ...drawn(EARLY, early), draws: 1 }, formula);
    });
  });

  it("decides an IFS by its conditions in turn, as the formula with the picked cell written in place", () => {
    const formula = "=SUM(IFERROR(IFS(RAND()<0.3,A1,RAND()<0.6,A2,TRUE,NA()),A1):A3)";
    assert.deepEqual(drawn(LATE, formula), { ...drawn(LATE, "=SUM(A2:A3)"), draws: 2 });
    assert.deepEqual(drawn(EARLY, formula), { ...drawn(EARLY, "=SUM(A1:A3)"), draws: 2 });
  });

  it("reads a picked value the call does not catch as the error the range end answers", () => {
    assert.deepEqual(drawn(EARLY, "=SUM(IFERROR(IF(RAND()<0.5,5,A1),A1):A3)"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn(EARLY, "=SUM(IFNA(IF(RAND()<0.5,1/0,A1),A1):A3)"), { answer: "#DIV/0!", draws: 1 });
  });

  it("passes the cell a pick picks through a pick that draws nothing", () => {
    expectSame(LATE, "=ROWS(IFNA(IF(RAND(),IF(TRUE,A2,A1),A1),A1):A3)", "=LET(d,IFNA(IF(RAND(),IF(TRUE,A2,A1),A1),A1),ROWS(d:A3))");
    assert.deepEqual(drawn(LATE, "=SUM(IFERROR(IF(RAND(),IF(TRUE,A2,A1),A1),A1):A3)"), { answer: 5, draws: 1 });
  });

  it("reads a pick as before beside another draw, in a piece of the formula, glued to an intersection or chain, beside a range fallback, where its function never reads it, or with a count its function does not take", () => {
    const before: [string, { answer: CellValue; draws: number }][] = [
      ["=ROWS(IFERROR(IF(RAND(),IF(RAND(),A2,A1),A1),A1):A3 A2)", { answer: "#VALUE!", draws: 2 }],
      ["=ROWS(A2 A1:IFERROR(IF(RAND(),A3,A1),A1))", { answer: "#VALUE!", draws: 1 }],
      ["=SUM((IFERROR(IF(RAND(),A2,A1),A1):A3) A2)", { answer: "#VALUE!", draws: 1 }],
      ["=ROWS(IFERROR(IF(RAND(),A2,A1),A1):A3:A3)", { answer: "#VALUE!", draws: 1 }],
      ["=COUNTIF(IFNA(IF(RAND(),IF(TRUE,A2,A1),A1),A1):A3,2)", { answer: "#VALUE!", draws: 1 }],
      ["=IF(RAND()<2,SUM(IFERROR(IF(RAND()<0.5,1/0,A1),A2):A3),0)", { answer: 5, draws: 2 }],
      ["=SUM(IFERROR(IF(RAND()<0.5,A1,A2),A1):A3)+SUM(IF(RAND()<0.5,A2,A1):A3)", { answer: "#VALUE!", draws: 2 }],
      ["=IF(TRUE,SUM(IFERROR(IF(RAND()<0.5,A1,A2),A1):A3)+SUM(IF(RAND()<0.5,A2,A1):A3),1)", { answer: "#VALUE!", draws: 2 }],
      ["=LET(x,A2,SUM(IFERROR(IF(RAND(),x,A1),A1):A3))", { answer: "#VALUE!", draws: 1 }],
      ["=ROWS(IFNA(IF(RAND()<0.5,NA(),A2),A1:A1):A3)", { answer: "#VALUE!", draws: 1 }],
      ["=NA()+SUM(IFERROR(IF(RAND(),A2,A1),A1:A1):A3)", { answer: "#N/A", draws: 0 }],
      ["=SUM(IFERROR(IF(RAND(),Missing!A2,A1),A1:A1):A3)", { answer: "#REF!", draws: 0 }],
      ["=SUM(IFNA(IF(RAND(),Missing!A2,A1),A1):A3)", { answer: "#REF!", draws: 1 }],
      ["=SUM(IFERROR(IF(RAND()<0.5,A1,A2),A1):IF(RAND()<0.5,A2,A3))", { answer: "#VALUE!", draws: 2 }],
      ["=SUM(IFERROR(IF(RAND()<0.5,A1,A2),A1):A3,IF(RAND()<0.5,A2,A3):A3)", { answer: "#VALUE!", draws: 2 }],
      ["=SUM(RAND(),IFERROR(IF(RAND()<0.5,1/0,A1),A1):A3)", { answer: "#VALUE!", draws: 2 }],
      ["=PI(IFERROR(IF(RAND(),A2,A1),A1:A1):A3)", { answer: "#ERROR!", draws: 0 }],
      ["=SUM(IFNA(IF(RAND(),A2,A1,A3),A1:A1):A3)", { answer: "#ERROR!", draws: 0 }],
      ["=SUM(IFERROR(IFS(RAND(),A2,A1),A1):A3)", { answer: 6, draws: 0 }],
      ["=SUM(IFERROR(SWITCH(RAND(),A2),A1):A3)", { answer: 6, draws: 0 }],
    ];
    before.forEach(([formula, answered]) => assert.deepEqual(drawn(LATE, formula), answered, formula));
  });
});
