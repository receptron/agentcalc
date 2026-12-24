// A choosing call whose first deciding argument surely answers a table (an expression over a literal-sized multi-cell
// RANDARRAY) is not decided ahead when read as a reference or by an aggregate: it is calculated once, element by
// element, and answers from that one draw (#279).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";

const FIRST: CellArray = [[0.1, 0.9]];
const SECOND: CellArray = [[0.9, 0.1]];

/** Everything `formula` below A1:A4 holding 1 to 4 spills, RANDARRAY answering `tables` in turn, and how many it answered. */
function drawnBelow(formula: string, tables: readonly CellArray[]): { answer: CellValue[][]; draws: number } {
  const randArray = functionRegistry.get("RANDARRAY");
  assert.ok(randArray);
  const queue = [...tables];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...randArray, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: formula }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
    const rows = sheet?.data.slice(data.length - 1) ?? [];
    return { answer: rows.map((row) => row.filter((cell) => cell !== null && cell !== "")), draws: drawn.count };
  } finally {
    functionRegistry.register(randArray);
  }
}

const once = (answer: CellValue[][]): { answer: CellValue[][]; draws: number } => ({ answer, draws: 1 });

describe("a choice decided by a drawn table is calculated once (#279)", () => {
  it("AGGREGATE's k answers from the first table, where errors are kept or left out", () => {
    const k = "IF(RANDARRAY(1,2)<0.2,1,2)";
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,${k})`, [FIRST, SECOND]), once([[4, 3]]));
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,6,A1:A4,${k})`, [FIRST, SECOND]), once([[4, 3]]));
    assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,${k})`, [SECOND, FIRST]), once([[3, 4]]));
  });

  it("each choosing function decided by the drawn table", () => {
    const choices = [
      "IFS(RANDARRAY(1,2)<0.2,1,TRUE,2)",
      "CHOOSE((RANDARRAY(1,2)>=0.2)+1,1,2)",
      "SWITCH(RANDARRAY(1,2)<0.2,TRUE,1,2)",
      "IFERROR(1/(RANDARRAY(1,2)<0.2),2)",
      "IFNA(2-(RANDARRAY(1,2)<0.2),9)",
    ];
    choices.forEach((choice) => assert.deepEqual(drawnBelow(`=AGGREGATE(14,4,A1:A4,${choice})`, [FIRST, SECOND]), once([[4, 3]]), choice));
  });

  it("an aggregate and a reference reader read it once", () => {
    assert.deepEqual(drawnBelow("=SUM(IF(RANDARRAY(1,2)<0.2,1,2))", [FIRST, SECOND]), once([[3]]));
    assert.deepEqual(drawnBelow("=SUM(IF(RANDARRAY(1,2)<0.2,A1,A4))", [FIRST, SECOND]), once([[5]]));
    assert.deepEqual(drawnBelow("=ISREF(IF(RANDARRAY(1,2)<0.2,A1,A2))", [FIRST, SECOND]), once([[false]]));
    assert.deepEqual(drawnBelow("=ROWS(IF(RANDARRAY(2,1)<0.2,A1,A2))", [[[0.1], [0.9]], SECOND]), once([[2]]));
  });

  it("two choices written alike draw once each", () => {
    const k = "IF(RANDARRAY(1,2)<0.2,1,2)";
    assert.deepEqual(drawnBelow(`=SUM(${k},${k})`, [FIRST, SECOND]), { answer: [[6]], draws: 2 });
  });

  it("a one-cell, calculated-size, nested or chosen table is decided as before", () => {
    const cells: CellArray[] = [[[0.1]], [[0.9]], [[0.1]]];
    assert.equal(drawnBelow("=SUM(IF(RANDARRAY(1,1)<0.2,1,2))", cells).draws, cells.length);
    assert.equal(drawnBelow("=SUM(IF(RANDARRAY(1,A2)<0.2,1,2))", [FIRST, SECOND]).draws, 2);
    assert.equal(drawnBelow("=SUM(IFNA(IF(RANDARRAY(1,2)<0.2,1,NA()),2))", [FIRST, SECOND]).draws, 2);
    assert.equal(drawnBelow("=SUM(IF(RANDARRAY(1,2,0,1)<0.2,1,2))", [FIRST, SECOND]).draws, 2);
  });

  it("a name split from its bracket is no call, so a later condition is not reached (as on main)", () => {
    const below = (formula: string): CellValue[][] => {
      const data = [[{ v: 1 }], [{ v: 2 }], [{ v: formula }]];
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
      return sheet?.data.slice(data.length - 1) ?? [];
    };
    assert.deepEqual(below("=COUNT(IFS(RANDARRAY (2),1,SEQUENCE(A3),2))"), [[0]]);
    assert.deepEqual(below("=COUNT(SWITCH(RANDARRAY (2),SEQUENCE(A3),1,2))"), [[0]]);
    assert.equal(drawnBelow("=SUM(IF(INDEX(RANDARRAY(1,2),1,1)<0.2,1,2))", [FIRST, SECOND]).draws, 1);
  });
});

const DECIDERS = ["RANDARRAY(1,2)<0.2", "1/(RANDARRAY(1,2)<0.2)", "RANDARRAY(1,2)<#N/A"];
const CHOOSERS: readonly ((decider: string, x: string, y: string) => string)[] = [
  (d, x, y) => `IF(${d},${x},${y})`,
  (d, x) => `IFERROR(${d},${x})`,
  (d, x) => `IFNA(${d},${x})`,
  (d, x, y) => `IFS(${d},${x},TRUE,${y})`,
  (d, x, y) => `CHOOSE((${d})+1,${x},${y})`,
  (d, x, y) => `SWITCH(${d},TRUE,${x},${y})`,
];
const BRANCHES: readonly (readonly [string, string])[] = [
  ["1", "2"],
  ["A1", "A2:A3"],
  ['"t"', "TRUE"],
  ["#N/A", "{1,2}"],
];
const READERS = ["=AGGREGATE(14,4,A1:A4,_)", "=AGGREGATE(9,6,_)", "=SUM(_)", "=COUNT(_)", "=ISREF(_)", "=ROWS(_)", "=AREAS(_)", "=_"];

describe("a choice decided by a drawn table answers from its first draw, whatever reads it", () => {
  it("answers as a RANDARRAY answering the first table every time, from one draw", () => {
    DECIDERS.forEach((decider) =>
      CHOOSERS.forEach((choose) =>
        BRANCHES.forEach(([x, y]) =>
          READERS.forEach((reader) => {
            const formula = reader.replace("_", choose(decider, x, y));
            const scripted = drawnBelow(formula, [FIRST, SECOND]);
            assert.deepEqual(scripted, once(drawnBelow(formula, [FIRST, FIRST, FIRST]).answer), formula);
          }),
        ),
      ),
    );
  });
});
