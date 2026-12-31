// A call over arrays whose one scalar operand is an aggregate of a drawn choice answering a LET that passes a plain
// reference by its text draws that operand once, as the formula with the reference written in place does (#1000). A LET
// doing anything more is read as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A3 hold 1, 2 and 7.
const STORED_ROWS = [[{ v: 1 }], [{ v: 2 }], [{ v: 7 }]];

/** The column `formula` spills from its own cell down, with RAND answering `draws` in turn, and how many times RAND was
 *  called. */
function drawnSpill(formula: string, draws: readonly number[]): { spill: CellValue[]; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const taken: number[] = [];
  functionRegistry.register({ ...rand, handler: () => (taken.push(1), draws[(taken.length - 1) % draws.length] ?? 0) });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]] }]);
    return { spill: (sheet?.data.slice(STORED_ROWS.length) ?? []).map((row) => row[0] ?? null), draws: taken.length };
  } finally {
    functionRegistry.register(rand);
  }
}

/** What `formula` answers in its own cell with RAND answering `draws` in turn, and how many times RAND was called. */
function drawnAnswer(formula: string, draws: readonly number[]): { answer: CellValue; draws: number } {
  const { spill, draws: taken } = drawnSpill(formula, draws);
  return { answer: spill[0] ?? null, draws: taken };
}

const RANGE_FIRST = [0.2, 0.8];
const ONE_FIRST = [0.8, 0.2];
const CYCLE = [0.2, 0.8, 0.3, 0.7, 0.1, 0.9, 0.4, 0.6];
const RANGE = "A1:A3";
// Where each formula is written with the reference or a LET passing it.
const PLACE = "@";

describe("a lifted aggregate of a drawn choice answering a LET passing a reference", () => {
  it("is drawn once, as the formula with the reference written in place", () => {
    assert.deepEqual(drawnAnswer("=SUM(SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1))+A1:A2)", RANGE_FIRST), { answer: 23, draws: 1 });
    assert.deepEqual(drawnAnswer("=SUM(SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1))+A1:A2)", ONE_FIRST), { answer: 5, draws: 1 });
    const lets = ["LET(x,A1:A3,x)", "LET(x,A1:A3,y,x,y)", "LET( x , A1:A3 , x )", "let(x,A1:A3,x)", "LET(x,A1:A3,A1:A3)"];
    const formulas = [
      "=SUM(SUM(IF(RAND()<0.5,@,1))+A1:A2)",
      "=SUM(IF(RAND()<0.5,@,1))+{1;2}",
      "=ROUND(AVERAGE(IF(RAND()<0.5,@,1)),{0;1})",
      "=MAX(SUM(CHOOSE(1+INT(2*RAND()),@,5))*A1:A3)",
    ];
    formulas.forEach((formula) =>
      lets.forEach((written) =>
        [RANGE_FIRST, ONE_FIRST].forEach((draws) => {
          const letForm = formula.replaceAll(PLACE, written);
          const expected = drawnSpill(formula.replaceAll(PLACE, RANGE), draws);
          assert.deepEqual(drawnSpill(letForm, draws), expected, letForm);
          assert.equal(expected.draws, 1, letForm);
        }),
      ),
    );
  });

  it("is read as before where the LET does more than pass a reference", () => {
    [
      "=SUM(SUM(IF(RAND()<0.5,LET(x,A1:A3,x+0*RAND()),1))+A1:A2)",
      "=SUM(SUM(LET(x,A1:A3,IF(RAND()<0.5,x,1)))+A1:A2)",
      "=SUM(SUM(IF(RAND()<0.5,LET(x,1,A1:A3),1))+A1:A2)",
    ].forEach((formula) => assert.equal(drawnAnswer(formula, RANGE_FIRST).draws > 1, true, formula));
  });

  it("is read as on main where anything else in the cell draws or the choice is a computed range end", () => {
    const drawn = "SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1))";
    // Each answer and draw count is main's, with RAND answering CYCLE in turn.
    [
      [`=SUM(${drawn}+A1:A2)+IF(RAND()<0.5,A1,1)`, 15, 3],
      [`=SUM(ROUND(${drawn},{1;2}))+SUM(IF(RAND()<0.5,A1:A3,1))`, 21, 3],
      [`=SORT({1;2}*RAND())+${drawn}`, 1.2, 3],
      [`=${drawn}+SORT({1;2}*RAND())`, 1.2, 3],
      ["=IFERROR(SUM(SUM(IF(RAND()<0.5,LET(x,A1,x),1):A3)+A1:A2),RAND())", 0.1, 13],
      ["=ROUND(SUM(IF(RAND()<0.5,LET(x,A1,x),A2):A3),{1;2})", 9, 4],
      ["=IF(RAND()<0.5,ROWS(IF(RAND()<0.5,LET(x,A1:A3,x),1))+A1:A2,0)", 4, 5],
      ["=IF(RAND()<0.5,SUM((LET(x,A1:A3,x),A2),RAND())+A1:A2,0)", "#VALUE!", 3],
      ["=SUM(IFERROR(SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1/0))+SEQUENCE(2),0))", 11, 4],
      ["=SUM(IFERROR(SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1/0))+SORT(A1:A2),0))", 11, 4],
      [`=SUM(IF(${drawn}+SEQUENCE(2)<5,1,2))`, 3, 4],
      ["=SUM(IF(ROWS(IF(RAND()<0.5,LET(x,A1:A3,x),1))+A1:A2,A1,1):A3)", "#VALUE!", 15],
      [`=SUM((${drawn}+A1:A2):A3)`, "#VALUE!", 2],
      [`=SUM(A1:(${drawn}+A1:A2))`, "#VALUE!", 2],
      [`=SUM(${drawn}+(A1):A2)`, 14, 2],
    ].forEach(([formula = "", answer, draws]) => assert.deepEqual(drawnAnswer(String(formula), CYCLE), { answer, draws }, String(formula)));
  });

  it("spills as on main where an array decision or an outer lift reads it", () => {
    const drawn = "SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1))";
    // Each spill and draw count is main's, with RAND answering CYCLE in turn.
    [
      ["=IF(SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1/0))+A1:A2,A1:A3,1)", [1, "#DIV/0!", "#N/A"], 2],
      [`=ABS(SUM(${drawn}+{1;2})+A1:A2)`, [15, 16], 4],
      [`=ROUND(SUM(ROUND(${drawn},{0;1}))+A1:A2,0)`, [12, 13], 4],
      [`=SUM(${drawn}+{1;2})+SUM(1)+A1:A2`, [16, 17], 4],
      [`=INT(SUM(INT(${drawn}+{0;1}))+A1:A2)`, [13, 14], 4],
    ].forEach(([formula = "", spill, draws]) => assert.deepEqual(drawnSpill(String(formula), CYCLE), { spill, draws }, String(formula)));
  });
});
