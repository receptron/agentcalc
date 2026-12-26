// AGGREGATE's k written as one INDEX, OFFSET or INDIRECT call over single values that names a failed reference is that
// error: k is not calculated again, so a draw inside it happens once (#279). Other forms are read again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

const [HIGH, LOW] = [0.9, 0.1];

/** The answer of `formula` below A1:A4 holding 1 to 4, `RAND()` answering `draws` in turn. */
function drawnBelow(formula: string, draws: readonly number[]): { answer: CellValue | undefined; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const queue = [...draws];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...rand, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: formula }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
    return { answer: sheet?.data[data.length - 1]?.[0], draws: drawn.count };
  } finally {
    functionRegistry.register(rand);
  }
}

/** Everything `formula` below A1:A4 holding 1 to 4 spills, row by row. */
function spilledBelow(formula: string): CellValue[][] {
  const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data.slice(data.length - 1) ?? []).map((row) => row.filter((cell) => cell !== null && cell !== ""));
}

const answered = (answer: CellValue, draws: number): { answer: CellValue; draws: number } => ({ answer, draws });

describe("AGGREGATE's k naming a failed reference is read once (#279)", () => {
  it("INDEX past its range answers #REF! from the one draw; within it, the reference drawn", () => {
    const formula = "=AGGREGATE(14,4,A1:A4,INDEX(A1:A4,IF(RAND()>0.2,9,1)))";
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), answered("#REF!", 1));
    assert.deepEqual(drawnBelow(formula, [LOW, HIGH]), answered(4, 1));
  });
  it("OFFSET off the sheet, INDIRECT of no reference and INDEX past its areas likewise", () => {
    const offset = "=AGGREGATE(14,4,A1:A4,OFFSET(A1,IF(RAND()>0.2,-9,1),0))";
    assert.deepEqual(drawnBelow(offset, [HIGH, LOW]), answered("#REF!", 1));
    assert.deepEqual(drawnBelow(offset, [LOW, HIGH]), answered(3, 1));
    const indirect = '=AGGREGATE(15,4,A1:A4,INDIRECT(IF(RAND()>0.2,"zz","A2")))';
    assert.deepEqual(drawnBelow(indirect, [HIGH, LOW]), answered("#REF!", 1));
    assert.deepEqual(drawnBelow(indirect, [LOW, HIGH]), answered(2, 1));
    const area = "=AGGREGATE(14,4,A1:A4,INDEX((A1,A2),1,1,IF(RAND()>0.2,3,2)))";
    assert.deepEqual(drawnBelow(area, [HIGH, LOW]), answered("#REF!", 1));
    assert.deepEqual(drawnBelow(area, [LOW, HIGH]), answered(3, 1));
  });
  it("a choice deciding no argument answers its error from the one draw (as on main)", () => {
    const formula = "=AGGREGATE(14,4,A1:A4,CHOOSE(IF(RAND()>0.2,5,1),A2))";
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), answered("#VALUE!", 1));
    assert.deepEqual(drawnBelow(formula, [LOW, HIGH]), answered(3, 1));
  });
  it("keeps the answers without a draw: a failed reference's error, and positions in an array lifted", () => {
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,INDEX(A1:A4,9))", []), answered("#REF!", 0));
    assert.deepEqual(drawnBelow("=AGGREGATE(14,6,A1:A4,OFFSET(A1,{-1,1},0))", []), answered("#VALUE!", 0));
    assert.deepEqual(drawnBelow("=AGGREGATE(9,6,A1:A4,INDEX(A1:A4,{1,9}))", []), answered(11, 0));
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IF(RAND()>0.2,XX!A1,A1))", [HIGH]), answered("#REF!", 0));
  });
  it("keeps calculating k as a value where the failed call lifts or a LET named it", () => {
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,INDEX(A1:A4,A1:A3))"), [[4], [3], [2]]);
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,INDEX((A1,A2),{1,2},1,3))"), [["#VALUE!", "#VALUE!"]]);
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,LET(x,,IF(ISBLANK(x),1,#N/A)))"), [[4]]);
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,LET(x,,INDEX(A1:A4,x)))"), [[4], [3], [2], [1]]);
  });
  it("keeps the error a missing sheet or a calculated reference decides first", () => {
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,INDEX((A1,XX!A1),-1))"), [["#REF!"]]);
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,INDEX((A1,XX!A1),1/0))"), [["#REF!"]]);
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,OFFSET(IF(TRUE,NA(),A1),0,0))"), [["#N/A"]]);
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,OFFSET(CHOOSE(1,1/0,A1),0,0))"), [["#DIV/0!"]]);
  });
});

describe("a catcher's first argument written as one reference call is read once (#279)", () => {
  it("AGGREGATE's k answers from the one draw, a failed reference IFNA does not catch included", () => {
    const ifna = "=AGGREGATE(14,4,A1:A4,IFNA(INDEX(A1:A4,IF(RAND()>0.2,9,1)),1))";
    assert.deepEqual(drawnBelow(ifna, [HIGH, LOW]), answered("#REF!", 1));
    assert.deepEqual(drawnBelow(ifna, [LOW, HIGH]), answered(4, 1));
    const offset = "=AGGREGATE(14,4,A1:A4,IFERROR(OFFSET(A1,IF(RAND()>0.2,-9,1),0),3))";
    assert.deepEqual(drawnBelow(offset, [HIGH, LOW]), answered(2, 1));
    assert.deepEqual(drawnBelow(offset, [LOW, HIGH]), answered(3, 1));
    const indirect = '=AGGREGATE(15,4,A1:A4,IFNA(INDIRECT(IF(RAND()>0.2,"zz","A2")),1))';
    assert.deepEqual(drawnBelow(indirect, [HIGH, LOW]), answered("#REF!", 1));
    assert.deepEqual(drawnBelow(indirect, [LOW, HIGH]), answered(2, 1));
  });
  it("ISREF, CELL and ROWS read the catcher with one draw", () => {
    const caught = "IFERROR(INDEX(A1:A4,IF(RAND()>0.2,9,2)),1)";
    [`=ISREF(${caught})`, `=CELL("address",${caught})`, `=ROWS(${caught})`].forEach((formula) => {
      assert.equal(drawnBelow(formula, [HIGH, LOW]).draws, 1, formula);
      assert.equal(drawnBelow(formula, [LOW, HIGH]).draws, 1, formula);
    });
  });
  it("two catchers written alike draw once each", () => {
    const caught = "ISREF(IFERROR(INDEX(A1:A4,IF(RAND()>0.2,9,2)),1))";
    assert.deepEqual(drawnBelow(`=${caught}+${caught}`, [HIGH, LOW]), answered(0, 2));
  });
  it("hands the kept value to the catcher's handler where the operand is not otherwise reused", () => {
    const formula = "=AGGREGATE(14,4,A1:A4,IFERROR(INDEX(A1:A4,IF(RAND()>0.2,2,SPARKLINE(A1:A4))),1))";
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), answered(3, 1));
  });
  it("takes each catcher's own draw where two written alike share one formula", () => {
    const k = "AGGREGATE(14,4,A1:A4,IFERROR(INDEX(A1:A4,IF(RAND()>0.2,9,2)),1))";
    assert.deepEqual(drawnBelow(`=10*${k}+${k}`, [HIGH, LOW]), answered(43, 2));
    assert.deepEqual(drawnBelow(`=10*${k}+${k}`, [LOW, HIGH]), answered(34, 2));
  });
  it("hands nothing on before a fallback that may answer a table, so a failure stops the catcher as before", () => {
    assert.deepEqual(spilledBelow("=AGGREGATE(14,4,A1:A4,IFNA(INDEX(1/0,1),{1;2}))"), [["#DIV/0!"]]);
    assert.deepEqual(spilledBelow("=COUNTA(IFNA(INDEX(A1:A4,Missing!A1),{1;2}))"), [[1]]);
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IFNA(INDEX(A1:A4,Missing!A1),SEQUENCE(2,1,RAND())))", [HIGH]), answered("#REF!", 0));
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IFERROR(INDEX(A1:A4,Missing!A1),{1;2}+RAND()))", [HIGH]), answered(3, 1));
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IFERROR(INDEX(A1:A4,IF(RAND()>0.2,9,2)),{1;2}))", [HIGH, LOW]), answered(3, 2));
  });
  it("answers as the catcher calculated alone, from the same draw", () => {
    ["IFNA(INDEX(A1:A4,IF(RAND()>0.2,9,1)),1)", "IFERROR(OFFSET(A1,IF(RAND()>0.2,-9,1),0),3)"].forEach((caught) => {
      [
        [HIGH, LOW],
        [LOW, HIGH],
      ].forEach((draws) => {
        const alone = drawnBelow(`=${caught}`, draws).answer;
        const k = typeof alone === "number" ? alone : null;
        const aggregate = drawnBelow(`=AGGREGATE(14,4,A1:A4,${caught})`, draws).answer;
        assert.deepEqual(aggregate, k === null ? alone : 5 - k, caught);
      });
    });
  });
});

describe("a catcher's first reference call answering no error is read once, whatever its fallback (#279)", () => {
  const FALLBACKS = ["A3", "A1:A2", '"t"', "{1;2}", "SUM(A1)", "INDEX(A1:A4,1)", "OFFSET(A1,0,0)", "INDEX(A1:A4,2):A3", "0"];
  const READERS = ["=AGGREGATE(14,4,A1:A4,_)", "=SINGLE(_)", "=SUM(_)", "=ROWS(_)", "=ISREF(_)"];

  it("answers as RAND answering its first draw every time, from one draw", () => {
    FALLBACKS.forEach((fallback) =>
      READERS.forEach((reader) =>
        [
          [HIGH, LOW],
          [LOW, HIGH],
        ].forEach(([first = 0, second = 0]) => {
          const drawn = reader.replace("_", `IFERROR(INDEX(A1:A4,IF(RAND()>0.2,2,3)),${fallback})`);
          const steady = drawnBelow(drawn, [first, first, first]).answer;
          assert.deepEqual(drawnBelow(drawn, [first, second]), answered(steady ?? "", 1), drawn);
        }),
      ),
    );
  });

  it("keeps the catcher's shape: lifted over a table fallback, one value before a reference call", () => {
    assert.deepEqual(drawnBelow("=ROWS(IFERROR(INDEX(A1:A4,IF(RAND()>0.2,2,3)),{1;2}))", [HIGH, LOW]), answered(2, 1));
    assert.deepEqual(drawnBelow("=ROWS(IFERROR(INDEX(A1:A4,IF(RAND()>0.2,2,3)),INDEX(A1:A4,1)))", [HIGH, LOW]), answered(1, 1));
  });

  it("an IFNA reads its first reference call once too", () => {
    assert.deepEqual(drawnBelow("=AGGREGATE(14,4,A1:A4,IFNA(INDEX(A1:A4,IF(RAND()>0.2,2,3)),INDEX(A1:A4,1)))", [HIGH, LOW]), answered(3, 1));
  });
});
