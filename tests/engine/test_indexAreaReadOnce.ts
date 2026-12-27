// INDEX over a union taken element by element (an array of positions) reads its area_num once: every element picks
// from the same area, and an area that draws draws once (#279).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

const UNION = "(A1:A2,A3:A4)";
const DRAWN_AREA = "IF(RAND()<0.5,1,2)";
const [HIGH, LOW] = [0.9, 0.1];

/** The answer of `formula` below A1:A5 holding 1 to 4 and the text "2", `RAND()` answering `draws` in turn. */
function drawnBelow(formula: string, draws: readonly number[], sheetName = "S"): { answer: CellValue[][]; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const queue = [...draws];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...rand, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: "2" }], [{ v: formula }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: sheetName, data }]);
    return { answer: sheet?.data.slice(data.length - 1) ?? [], draws: drawn.count };
  } finally {
    functionRegistry.register(rand);
  }
}

describe("INDEX over a union with an array of positions and an area that draws", () => {
  it("picks every element from the area drawn once", () => {
    const formula = `=INDEX(${UNION},{1,2},1,${DRAWN_AREA})`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), { answer: [[3, 4]], draws: 1 });
    assert.deepEqual(drawnBelow(formula, [LOW, HIGH]), { answer: [[1, 2]], draws: 1 });
  });
  it("sums one area's cells", () => {
    assert.deepEqual(drawnBelow(`=SUM(INDEX(${UNION},{1;2},1,${DRAWN_AREA}))`, [HIGH, LOW]), { answer: [[7]], draws: 1 });
  });
  it("answers the drawn area's error in every element", () => {
    const formula = `=INDEX(${UNION},{1,2},1,IF(RAND()<0.5,1,1/0))`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), { answer: [["#DIV/0!", "#DIV/0!"]], draws: 1 });
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,IF(RAND()<0.5,1,3))`, [HIGH, LOW]), { answer: [["#REF!", "#REF!"]], draws: 1 });
  });
  it("answers an area written with an exponent as the whole area it picks, drawn once", () => {
    const below = (area: string): unknown => drawnBelow(`=INDEX(${UNION},{1,2},1,IF(RAND()<0.5,1,${area}))`, [HIGH, LOW, LOW]);
    assert.deepEqual(below("1E-8"), { answer: [["#VALUE!", "#VALUE!"]], draws: 1 });
    assert.deepEqual(below("1E22"), { answer: [["#REF!", "#REF!"]], draws: 1 });
  });
});

describe("INDEX over a union with a position written as a range, read as a reference, and an area that draws", () => {
  const rows = `INDEX(${UNION},A1:A2,1,${DRAWN_AREA})`;
  it("AGGREGATE's k picks every element from the area its reference reading drew", () => {
    const cases: readonly (readonly [string, readonly number[], CellValue[][]])[] = [
      [`=AGGREGATE(14,4,A1:A4,${rows})`, [HIGH, LOW], [[2], [1]]],
      [`=AGGREGATE(14,4,A1:A4,${rows})`, [LOW, HIGH], [[4], [3]]],
      [`=AGGREGATE(14,4,A1:A4,INDEX(${UNION},1,B1:B2,${DRAWN_AREA}))`, [HIGH, LOW], [[2], [2]]],
      [`=AGGREGATE(14,4,A1:A4,INDEX(${UNION},A1:A2,1,IF(RAND()<0.5,1,3)))`, [HIGH, LOW], [["#VALUE!"], ["#VALUE!"]]],
    ];
    cases.forEach(([formula, draws, answer]) => assert.deepEqual(drawnBelow(formula, draws), { answer, draws: 1 }, formula));
  });
  it("leaves another occurrence to draw its own", () => {
    const k = `AGGREGATE(14,4,A1:A4,${rows})`;
    assert.deepEqual(drawnBelow(`=${k}+${k}*10`, [HIGH, LOW]), { answer: [[42], [31]], draws: 2 });
  });
  it("keeps an area written as a plain number, and a position written as one cell, as before", () => {
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,INDEX(${UNION},A1:A2,1,2))`, []), { answer: [[2], [1]], draws: 0 });
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,INDEX(${UNION},A1,1,${DRAWN_AREA}))`, [HIGH, LOW]), { answer: [[2]], draws: 1 });
  });
});

describe("INDEX over a union with an array of positions, read as a reference, and an area that draws", () => {
  const rows = `INDEX(${UNION},{1;2},1,${DRAWN_AREA})`;
  it("each reference reader draws the area once", () => {
    const readers: readonly (readonly [string, CellValue[][]])[] = [
      [`=ISREF(INDEX(${UNION},{1,2},1,${DRAWN_AREA}))`, [[false]]],
      [`=ROWS(${rows})`, [[2]]],
      [`=AREAS(${rows})`, [[1]]],
      [`=CELL("address",${rows})`, [["#VALUE!"]]],
      [`=ROW(${rows})`, [["#VALUE!"], ["#VALUE!"]]],
      [`=COLUMN(${rows})`, [["#VALUE!"], ["#VALUE!"]]],
      [`=SINGLE(${rows})`, [[3]]],
      [`=@${rows}`, [[3]]],
    ];
    readers.forEach(([formula, answer]) => assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer, draws: 1 }, formula));
  });
  it("AGGREGATE's k picks every element from the first area drawn", () => {
    const formula = `=AGGREGATE(14,4,A1:A4,INDEX(${UNION},{1,2},1,${DRAWN_AREA}))`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), { answer: [[2, 1]], draws: 1 });
    assert.deepEqual(drawnBelow(formula, [LOW, HIGH]), { answer: [[4, 3]], draws: 1 });
  });
  it("a reader followed by the call taken element by element answers each from its own draw", () => {
    assert.deepEqual(drawnBelow(`=SUM(${rows})+ROWS(${rows})*10`, [HIGH, LOW]), { answer: [[27]], draws: 2 });
    assert.deepEqual(drawnBelow(`=ISREF(INDEX(${UNION},{1,2},1,${DRAWN_AREA}))+RAND()`, [HIGH, LOW]), { answer: [[LOW]], draws: 2 });
  });
  it("a position written like the area does not take the area's value", () => {
    const formula = `=AGGREGATE(14,4,A1:A4,INDEX(${UNION},${DRAWN_AREA},{1;1},${DRAWN_AREA}))`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW, HIGH]), { answer: [[2], [2]], draws: 3 });
  });
  it("an area drawn to an error answers that error, drawn once", () => {
    assert.deepEqual(drawnBelow(`=ROWS(INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,3)))`, [HIGH, LOW]), { answer: [["#REF!"]], draws: 1 });
  });
  it("a callback calling it draws once per call", () => {
    assert.deepEqual(drawnBelow(`=MAP({1,2},LAMBDA(x,ROWS(${rows})))`, [HIGH, LOW, HIGH]), { answer: [[2, 2]], draws: 2 });
  });
  it("AGGREGATE's k whose area draws to an error answers from that one draw, as the area written there would", () => {
    ["0", "3", "1/0"].forEach((bad) => {
      const formula = `=AGGREGATE(14,4,A1:A4,INDEX(${UNION},{1,2},1,IF(RAND()<0.5,1,${bad})))`;
      assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), { answer: [["#VALUE!", "#VALUE!"]], draws: 1 }, formula);
      assert.deepEqual(drawnBelow(formula, [LOW, HIGH]), { answer: [[4, 3]], draws: 1 }, formula);
      assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,INDEX(${UNION},{1,2},1,${bad}))`, []).answer, [["#VALUE!", "#VALUE!"]], bad);
    });
  });
  it("AGGREGATE's k whose area draws to an error, written twice alike, draws once for each", () => {
    const k = `INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,0))`;
    const formula = `=AGGREGATE(14,6,A1:A4,${k})+AGGREGATE(15,6,A1:A4,${k})`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), { answer: [["#VALUE!"], ["#VALUE!"]], draws: 2 });
    assert.deepEqual(drawnBelow(formula, [LOW, LOW]), { answer: [[5], [5]], draws: 2 });
  });
});

describe("INDEX over a union whose positions are computed with a call answering a reference, under a reader, whose area draws", () => {
  const rows = `INDEX(${UNION},{1;2}+0*INDEX(A1,1),1,${DRAWN_AREA})`;
  it("reads the area once though the call is rewritten with that reference before it is calculated", () => {
    const cases: readonly (readonly [string, readonly number[], CellValue[][]])[] = [
      [`=ROWS(${rows})`, [HIGH, LOW], [[2]]],
      [`=SINGLE(${rows})`, [HIGH, LOW], [[3]]],
      [`=SINGLE(${rows})`, [LOW, HIGH], [[1]]],
      [`=AGGREGATE(14,4,A1:A4,${rows})`, [HIGH, LOW], [[2], [1]]],
      [`=ISREF(${rows})`, [HIGH, LOW], [[false]]],
      [`=TRIMRANGE(${rows})`, [HIGH, LOW], [[3], [4]]],
      [`=SINGLE(IF(A1>0,${rows}))`, [HIGH, LOW], [[3]]],
      [`=SINGLE(INDEX(${UNION},1,{1,2}+0*INDEX(A1,1),${DRAWN_AREA}))`, [HIGH, LOW], [[3]]],
    ];
    cases.forEach(([formula, draws, answer]) => assert.deepEqual(drawnBelow(formula, draws), { answer, draws: 1 }, formula));
  });
  it("leaves another occurrence, and a call outside a reader, to draw their own", () => {
    assert.deepEqual(drawnBelow(`=SINGLE(${rows})+SINGLE(${rows})*10`, [HIGH, LOW]), { answer: [[13]], draws: 2 });
    assert.deepEqual(drawnBelow(`=SUM(${rows})`, [HIGH, LOW]), { answer: [[7]], draws: 1 });
  });
});

describe("an INDEX taken element by element standing as a range end, whose area draws", () => {
  const rows = `INDEX(${UNION},{1;2},1,${DRAWN_AREA})`;
  it("reads the end for its reference and calculates it from the one draw", () => {
    const cases: readonly (readonly [string, readonly number[], CellValue[][]])[] = [
      [`=SUM(A1:${rows})`, [HIGH, LOW], [["#VALUE!"]]],
      [`=SUM(${rows}:A4)`, [LOW, HIGH], [["#VALUE!"]]],
      [`=ROWS(A1:(${rows}))`, [HIGH, LOW], [["#VALUE!"]]],
      [`=SUM(A1:INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,3)))`, [HIGH, LOW], [["#REF!"]]],
      [`=SUM(A1:INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,3)))`, [LOW, HIGH], [["#VALUE!"]]],
      [`=SUM(A1:INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,1/0)))`, [HIGH, LOW], [["#DIV/0!"]]],
      [`=SUM(A1:INDEX(${UNION},1,{1,2},${DRAWN_AREA}))`, [HIGH, LOW], [["#VALUE!"]]],
    ];
    cases.forEach(([formula, draws, answer]) => assert.deepEqual(drawnBelow(formula, draws), { answer, draws: 1 }, formula));
  });
  it("leaves another occurrence to draw its own", () => {
    assert.deepEqual(drawnBelow(`=IFERROR(SUM(A1:${rows}),0)+IFERROR(SUM(A1:${rows}),0)`, [HIGH, LOW]), { answer: [[0]], draws: 2 });
    assert.deepEqual(drawnBelow(`=IFERROR(SUM(A1:${rows}),SUM(${rows}))`, [HIGH, LOW]), { answer: [[3]], draws: 2 });
  });
  it("keeps an area written as a plain number, and a picked INDEX, as before", () => {
    assert.deepEqual(drawnBelow(`=SUM(A1:INDEX(${UNION},{1;2},1,2))`, []), { answer: [["#VALUE!"]], draws: 0 });
    assert.deepEqual(drawnBelow(`=SUM(A1:INDEX(${UNION},{1;2},1,3))`, []), { answer: [["#REF!"]], draws: 0 });
    assert.deepEqual(drawnBelow(`=SUM(A1:INDEX(${UNION},2,1,${DRAWN_AREA}))`, [HIGH, LOW]), { answer: [["#VALUE!"]], draws: 1 });
  });
});

describe("INDEX over a union with an array of positions and an area that does not draw", () => {
  const pins: readonly (readonly [string, CellValue[][]])[] = [
    ["2", [[3, 4]]],
    ["SUM(1,1)", [[3, 4]]],
    ['"2"', [[3, 4]]],
    ["A5", [[3, 4]]],
    ["TRUE", [[1, 2]]],
    ["2.9", [[3, 4]]],
    ["3", [["#REF!", "#REF!"]]],
    ["0", [["#VALUE!", "#VALUE!"]]],
    ['"x"', [["#VALUE!", "#VALUE!"]]],
    ["1/0", [["#DIV/0!", "#DIV/0!"]]],
    ["NA()", [["#N/A", "#N/A"]]],
    ["XX!A1", [["#REF!", "#REF!"]]],
    ["{1,2}", [["#VALUE!", "#VALUE!"]]],
  ];
  pins.forEach(([area, expected]) => {
    it(`area ${area} answers as written`, () => {
      assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,${area})`, []), { answer: expected, draws: 0 });
    });
  });
  it("an area naming a sheet the workbook lacks is read as written, its sheet before any draw", () => {
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,IF(TRUE,2,XX!A1))`, []), { answer: [["#REF!", "#REF!"]], draws: 0 });
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,IF(RAND()<0.5,1,XX!A1))`, [HIGH]).draws, 0);
  });
  it("a reference naming a sheet the workbook lacks keeps its fallback's draws", () => {
    const formula = `=IFERROR(INDEX((XX!A1:A2,A3:A4),{1,2},1,${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer: [[HIGH, LOW]], draws: 2 });
  });
  it("a position naming a sheet the workbook lacks keeps its fallback's draws", () => {
    const fallbackOf = (row: string, column: string): string => `=IFERROR(INDEX((A1:A2,A3:A4),${row},${column},${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(fallbackOf("{1,2}", "IF(TRUE,1,XX!A1)"), [HIGH, LOW, LOW]), { answer: [[HIGH, LOW]], draws: 2 });
  });
  it("an area or position whose missing sheet IFERROR catches reads its fallback, the area drawn once (#847)", () => {
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,IFERROR(XX!A1,2))`, []), { answer: [[3, 4]], draws: 0 });
    const formula = `=IFERROR(INDEX((A1:A2,A3:A4),IFERROR(XX!A1,1),{1,2},${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer: [[3, LOW]], draws: 2 });
    const underOperator = `=IFERROR(INDEX((A1:A2,A3:A4),IFERROR(XX!A1,1)+0,{1,2},${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(underOperator, [HIGH, LOW, LOW, HIGH]), { answer: [[LOW, HIGH]], draws: 4 });
    const underChoice = `=INDEX((A1:A2,A3:A4),{1,2},IF(TRUE,IFERROR(XX!A1,1),1),${DRAWN_AREA})`;
    assert.deepEqual(drawnBelow(underChoice, [HIGH, LOW, LOW]), { answer: [["#REF!", "#REF!"]], draws: 0 });
    const pastBlank = `=INDEX((A1:A2,A3:A4),{1,2},IF(FALSE,B1,IFERROR(XX!A1,1)),${DRAWN_AREA})`;
    assert.deepEqual(drawnBelow(pastBlank, [HIGH, LOW, LOW]), { answer: [["#REF!", "#REF!"]], draws: 0 });
    const inReader = `=INDEX((A1:A2,A3:A4),{1,2},1,SUM(IFERROR(XX!A1,0),${DRAWN_AREA}-1))`;
    assert.deepEqual(drawnBelow(inReader, [HIGH, LOW, LOW]), { answer: [[1, 2]], draws: 1 });
  });
  it("a position naming a sheet whose name is a function's still reads the area once", () => {
    const formula = `=INDEX(${UNION},{1,2},DSUM!A1,${DRAWN_AREA})`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW], "DSUM"), { answer: [[3, 4]], draws: 1 });
  });
  it("an array, which takes no area, keeps its fallback's draws", () => {
    const formula = `=IFERROR(INDEX({1;2},{1,2},1,${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer: [[HIGH, LOW]], draws: 2 });
  });
  it("a single position reads the area once, as before", () => {
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},2,1,${DRAWN_AREA})`, [HIGH]), { answer: [[4]], draws: 1 });
  });
});

describe("OFFSET moving from an INDEX whose area or position draws", () => {
  const picked = `INDEX(${UNION},1,1,${DRAWN_AREA})`;
  it("moves from the cell the one draw picked", () => {
    assert.deepEqual(drawnBelow(`=OFFSET(${picked},0,0)`, [HIGH, LOW]), { answer: [[3]], draws: 1 });
    assert.deepEqual(drawnBelow(`=OFFSET(${picked},0,0)`, [LOW, HIGH]), { answer: [[1]], draws: 1 });
    assert.deepEqual(drawnBelow(`=SUM(OFFSET(${picked},0,0,2))`, [HIGH, LOW]), { answer: [[7]], draws: 1 });
    assert.deepEqual(drawnBelow(`=OFFSET(INDEX(A1:A4,${DRAWN_AREA}),0,0)`, [HIGH, LOW]), { answer: [[2]], draws: 1 });
  });
  it("answers the error the one draw picked", () => {
    assert.deepEqual(drawnBelow(`=OFFSET(INDEX(${UNION},1,1,IF(RAND()<0.5,1,3)),0,0)`, [HIGH, LOW]), { answer: [["#REF!"]], draws: 1 });
  });
  it("is read as that one reference by a function reading the reference", () => {
    assert.deepEqual(drawnBelow(`=ROW(OFFSET(${picked},0,0))`, [HIGH, LOW]), { answer: [[3]], draws: 1 });
    assert.deepEqual(drawnBelow(`=CELL("address",OFFSET(${picked},0,0))`, [HIGH, LOW]), { answer: [["$A$3"]], draws: 1 });
  });
  it("two OFFSET calls written alike draw once each", () => {
    assert.deepEqual(drawnBelow(`=OFFSET(${picked},0,0)+OFFSET(${picked},0,0)*10`, [HIGH, LOW]), { answer: [[13]], draws: 2 });
  });
});

describe("OFFSET over an INDEX taken element by element whose area draws", () => {
  const rows = `INDEX(${UNION},{1;2},1,${DRAWN_AREA})`;
  it("checks and resolves the base from the one draw", () => {
    assert.deepEqual(drawnBelow(`=OFFSET(${rows},0,0)`, [HIGH, LOW]), { answer: [["#VALUE!"]], draws: 1 });
    assert.deepEqual(drawnBelow(`=OFFSET((${rows}),0,0)`, [LOW, HIGH]), { answer: [["#VALUE!"]], draws: 1 });
    assert.deepEqual(drawnBelow(`=ROWS(OFFSET(${rows},0,0))`, [HIGH, LOW]), { answer: [["#VALUE!"]], draws: 1 });
    const valid = `INDEX(${UNION},{1;2},1,IF(RAND()<0.5,3,2))`;
    assert.deepEqual(drawnBelow(`=OFFSET(${valid},0,0)`, [HIGH, LOW]), { answer: [["#VALUE!"]], draws: 1 });
    const failing = `INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,3))`;
    assert.deepEqual(drawnBelow(`=OFFSET(${failing},0,0)`, [HIGH, LOW]), { answer: [["#REF!"]], draws: 1 });
    assert.deepEqual(drawnBelow(`=OFFSET(INDEX(${UNION},1,{1,2},${DRAWN_AREA}),0,0)`, [HIGH, LOW]), { answer: [["#VALUE!"]], draws: 1 });
  });
  it("leaves another occurrence of the INDEX to draw its own", () => {
    assert.deepEqual(drawnBelow(`=IFERROR(OFFSET(${rows},0,0),0)+SUM(${rows})`, [HIGH, LOW]), { answer: [[3]], draws: 2 });
    assert.deepEqual(drawnBelow(`=OFFSET(${rows},0,0)+OFFSET(${rows},0,0)`, [HIGH, LOW]), { answer: [["#VALUE!"]], draws: 2 });
  });
  it("answers the base's error before a displacement that draws is read", () => {
    assert.deepEqual(drawnBelow(`=IFERROR(OFFSET(${rows},SUM(${rows})-7,0),0)`, [HIGH, LOW]), { answer: [[0]], draws: 1 });
  });
  it("keeps an area written as a plain number or left out, and a single area, as before", () => {
    assert.deepEqual(drawnBelow(`=OFFSET(INDEX(${UNION},{1;2},1,2),0,0)`, []), { answer: [["#VALUE!"]], draws: 0 });
    assert.deepEqual(drawnBelow(`=OFFSET(INDEX(${UNION},{1;2},1,3),0,0)`, []), { answer: [["#REF!"]], draws: 0 });
    assert.deepEqual(drawnBelow(`=OFFSET(INDEX(A1:A4,{1;2}),0,0)`, []), { answer: [["#VALUE!"]], draws: 0 });
  });
});

describe("a reader whose argument is TRIMRANGE over an INDEX taken element by element whose area draws", () => {
  const trimmed = `TRIMRANGE(INDEX(${UNION},{1;2},1,${DRAWN_AREA}))`;
  it("reads the range from the one draw that checked it", () => {
    const cases: readonly (readonly [string, readonly number[], CellValue[][]])[] = [
      [`=ROWS(${trimmed})`, [HIGH, LOW], [[2]]],
      [`=ISREF(${trimmed})`, [HIGH, LOW], [[false]]],
      [`=SINGLE(${trimmed})`, [HIGH, LOW], [[3]]],
      [`=SINGLE(${trimmed})`, [LOW, HIGH], [[1]]],
      [`=AGGREGATE(14,4,A1:A4,${trimmed})`, [HIGH, LOW], [[2], [1]]],
      [`=TRIMRANGE(${trimmed})`, [HIGH, LOW], [[3], [4]]],
      [`=ROWS(TRIMRANGE(INDEX(${UNION},{1;2},1,${DRAWN_AREA}),3))`, [HIGH, LOW], [[2]]],
      [`=SINGLE(TRIMRANGE(INDEX(${UNION},1,{1,2},${DRAWN_AREA})))`, [HIGH, LOW], [[3]]],
      [`=SINGLE(IF(A1>0,${trimmed}))`, [HIGH, LOW], [[3]]],
      [`=SINGLE(TRIMRANGE((INDEX(${UNION},{1;2},1,${DRAWN_AREA}))))`, [HIGH, LOW], [[3]]],
      [`=SINGLE(TRIMRANGE(((INDEX(${UNION},{1;2},1,${DRAWN_AREA})))))`, [HIGH, LOW], [[3]]],
      [`=AGGREGATE(14,4,A1:A4,TRIMRANGE((INDEX(${UNION},{1;2},1,${DRAWN_AREA}))))`, [HIGH, LOW], [[2], [1]]],
    ];
    cases.forEach(([formula, draws, answer]) => assert.deepEqual(drawnBelow(formula, draws), { answer, draws: 1 }, formula));
  });
  it("answers the error the one draw picked", () => {
    const failing = `TRIMRANGE(INDEX(${UNION},{1;2},1,IF(RAND()<0.5,1,3)))`;
    assert.deepEqual(drawnBelow(`=ROWS(${failing})`, [HIGH, LOW]), { answer: [["#REF!"]], draws: 1 });
    assert.deepEqual(drawnBelow(`=SINGLE(${failing})`, [LOW, HIGH]), { answer: [[1]], draws: 1 });
  });
  it("leaves another occurrence to draw its own", () => {
    const cases: readonly (readonly [string, readonly number[], CellValue[][], number])[] = [
      [`=SINGLE(${trimmed})+SINGLE(${trimmed})*10`, [HIGH, LOW], [[13]], 2],
      [`=SINGLE(${trimmed})+SUM(${trimmed})*10`, [HIGH, LOW], [[33]], 2],
    ];
    cases.forEach(([formula, draws, answer, count]) => assert.deepEqual(drawnBelow(formula, draws), { answer, draws: count }, formula));
  });
  it("draws a mode on its own", () => {
    const one = `INDEX(${UNION},{1},1,${DRAWN_AREA})`;
    assert.deepEqual(drawnBelow(`=SINGLE(TRIMRANGE(${one},${one}))`, [HIGH, LOW, LOW]), { answer: [[3]], draws: 2 });
  });
});

describe("TRIMRANGE over an INDEX taken element by element whose area draws", () => {
  const rows = `INDEX(${UNION},{1;2},1,${DRAWN_AREA})`;
  it("trims the area the one draw picked", () => {
    assert.deepEqual(drawnBelow(`=TRIMRANGE(${rows})`, [HIGH, LOW]), { answer: [[3], [4]], draws: 1 });
    assert.deepEqual(drawnBelow(`=TRIMRANGE(${rows})`, [LOW, HIGH]), { answer: [[1], [2]], draws: 1 });
    assert.deepEqual(drawnBelow(`=SUM(TRIMRANGE(${rows}))`, [HIGH, LOW]), { answer: [[7]], draws: 1 });
    assert.deepEqual(drawnBelow(`=LET(t,TRIMRANGE(${rows}),SUM(t))`, [HIGH, LOW]), { answer: [[7]], draws: 1 });
  });
  it("a mode draws on its own, never taking what the range's reading kept", () => {
    const one = `INDEX(${UNION},{1},1,${DRAWN_AREA})`;
    const added = "INDEX(%,{1},1,1+INT(2*RAND()))";
    const cases: readonly (readonly [string, readonly number[], CellValue[][]])[] = [
      [`=TRIMRANGE(${rows},SUM(${rows})-3)`, [HIGH, LOW, LOW, LOW], [[3], [4]]],
      [`=TRIMRANGE(${one},${one})`, [HIGH, LOW, LOW, LOW], [[3]]],
      [`=TRIMRANGE(${added.replace("%", UNION)},${added.replace("%", '(INDIRECT("A1:A2"),A3:A4)')},IF(TRUE,1,1))`, [LOW, HIGH, HIGH, HIGH], [[1]]],
    ];
    cases.forEach(([formula, draws, answer]) => assert.deepEqual(drawnBelow(formula, draws), { answer, draws: 2 }, formula));
  });
  it("two calls written alike, or one a LAMBDA calls per element, draw once each", () => {
    assert.deepEqual(drawnBelow(`=TRIMRANGE(${rows})+TRIMRANGE(${rows})*10`, [HIGH, LOW]), { answer: [[13], [24]], draws: 2 });
    assert.deepEqual(drawnBelow(`=MAP({1,2},LAMBDA(x,SUM(TRIMRANGE(${rows}))))`, [HIGH, LOW]), { answer: [[7, 3]], draws: 2 });
  });
});
