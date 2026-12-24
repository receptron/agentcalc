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

describe("INDEX over a union with an array of positions, read as a reference, and an area that draws", () => {
  const rows = `INDEX(${UNION},{1;2},1,${DRAWN_AREA})`;
  it("each reference reader draws the area once", () => {
    const readers: readonly (readonly [string, CellValue[][]])[] = [
      [`=ISREF(INDEX(${UNION},{1,2},1,${DRAWN_AREA}))`, [[false]]],
      [`=ROWS(${rows})`, [[2]]],
      [`=AREAS(${rows})`, [[1]]],
      [`=CELL("address",${rows})`, [["#VALUE!"]]],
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
  it("a call written alike elsewhere in the formula answers from its own draw", () => {
    const formula = `=IFERROR(OFFSET(${rows},0,0),0)+SUM(${rows})`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer: [[3]], draws: 2 });
  });
  it("OFFSET reading the call twice for its reference draws the area once", () => {
    assert.deepEqual(drawnBelow(`=OFFSET(${rows},0,0)`, [HIGH, LOW]).draws, 1);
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
});

describe("INDEX over a union read as a reference, written more than once in one reader", () => {
  it("a call written twice in one reader keeps nothing, each reading drawing afresh as on main", () => {
    const single = `INDEX(${UNION},{1},1,${DRAWN_AREA})`;
    [`=TRIMRANGE(${single},${single})`, `=TRIMRANGE(${single},ABS(${single}))`].forEach((formula) => {
      assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW, LOW]), { answer: [[1]], draws: 4 }, formula);
      assert.deepEqual(drawnBelow(formula, [LOW, HIGH, HIGH, HIGH]), { answer: [[3]], draws: 4 }, formula);
    });
  });
  it("a call written twice in another case keeps nothing; written once in any case, it is read once", () => {
    const single = `INDEX(${UNION},{1},1,${DRAWN_AREA})`;
    const lower = single.replace("INDEX", "index");
    const asMain = drawnBelow(`=TRIMRANGE(${single},${single}-3)`, [LOW, HIGH, HIGH, HIGH]);
    assert.deepEqual(drawnBelow(`=TRIMRANGE(${single},${lower}-3)`, [LOW, HIGH, HIGH, HIGH]), asMain);
    assert.deepEqual(drawnBelow(`=TRIMRANGE(${lower},${single}-3)`, [LOW, HIGH, HIGH, HIGH]), asMain);
    const upper = drawnBelow(`=AGGREGATE(14,4,A1:A4,${single})`, [HIGH, LOW]);
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,${lower})`, [HIGH, LOW]), upper);
    assert.equal(upper.draws, 1);
  });
  it("a call written inside a text literal is no second call", () => {
    const single = `INDEX(${UNION},{1},1,${DRAWN_AREA})`;
    [`=TRIMRANGE(${single},2+N("${single}"))`, `=TRIMRANGE(${single},2+N("abc"))`].forEach((formula) =>
      assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer: [[3]], draws: 1 }, formula),
    );
  });
  it("a call another argument comes to write alike, once resolved, reads its own draw", () => {
    const drawnArea = "1+INT(2*RAND())";
    ['INDIRECT("A1:A2")', "OFFSET(A1,0,0,2,1)", "A1:INDEX(A1:A2,2)"].forEach((range) => {
      const formula = `=TRIMRANGE(INDEX(${UNION},{1},1,${drawnArea}),INDEX((${range},A3:A4),{1},1,${drawnArea})-3,IF(TRUE,1,1))`;
      assert.deepEqual(drawnBelow(formula, [LOW, HIGH, HIGH, HIGH]), { answer: [[1]], draws: 2 }, formula);
    });
  });
  it("calls told apart only inside their text literals are two calls, whatever the literals' lengths", () => {
    const drawn = (text: string): string => `INDEX(${UNION},{1},1,IF(RAND()<0.5+N("${text}"),1,2))`;
    [
      ["1", "2"],
      ["1", "22"],
    ].forEach(([first = "", second = ""]) => {
      const formula = `=TRIMRANGE(${drawn(first)},${drawn(second)})`;
      assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW, LOW]), { answer: [[3]], draws: 2 }, formula);
    });
  });
  it("a call written once beside another reads its own draw", () => {
    const formula = `=TRIMRANGE(INDEX(${UNION},{1},1,${DRAWN_AREA}),INDEX(${UNION},{1},1,${DRAWN_AREA}+0))`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW]), { answer: [[3]], draws: 2 });
    assert.deepEqual(drawnBelow(formula, [LOW, HIGH]), { answer: [[1]], draws: 2 });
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
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,IFERROR(XX!A1,2))`, []), { answer: [["#REF!", "#REF!"]], draws: 0 });
    assert.deepEqual(drawnBelow(`=INDEX(${UNION},{1,2},1,IF(RAND()<0.5,1,XX!A1))`, [HIGH]).draws, 0);
  });
  it("a reference naming a sheet the workbook lacks keeps its fallback's draws", () => {
    const formula = `=IFERROR(INDEX((XX!A1:A2,A3:A4),{1,2},1,${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(formula, [HIGH, LOW, LOW]), { answer: [[HIGH, LOW]], draws: 2 });
  });
  it("a position naming a sheet the workbook lacks keeps its fallback's draws", () => {
    const fallbackOf = (row: string, column: string): string => `=IFERROR(INDEX((A1:A2,A3:A4),${row},${column},${DRAWN_AREA}),RAND())`;
    assert.deepEqual(drawnBelow(fallbackOf("{1,2}", "IF(TRUE,1,XX!A1)"), [HIGH, LOW, LOW]), { answer: [[HIGH, LOW]], draws: 2 });
    assert.deepEqual(drawnBelow(fallbackOf("IFERROR(XX!A1,1)", "{1,2}"), [HIGH, LOW, LOW]), { answer: [[HIGH, LOW]], draws: 2 });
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
