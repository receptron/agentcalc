// A plain LET beside `:` passes its reference without reading the cell, so a cell depending on the formula loops only
// where the reference written in place loops (#982). A catcher still reads its first cell to decide, as its IF spelling does.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

/** A1 and B1 as `SpreadsheetEngine` answers them with `a1` in A1, `b1` in B1, 3 in A2 and 1 in B2. */
function firstRow(a1: string, b1: string): CellValue[] {
  const data = [
    [{ v: a1 }, { v: b1 }],
    [{ v: 3 }, { v: 1 }],
  ];
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[0] ?? [];
}

// B1 depending on the formula's own cell A1, answering an error or a value.
const DEPENDING = ["=A1/0", "=A1*0+1", "=A1+1"];

describe("a plain LET range end naming a cell that depends on the formula", () => {
  it("answers as the reference written in place, with no loop", () =>
    DEPENDING.forEach((b1) => {
      [
        ["=ROWS(LET(x,B1,x):B2)", "=ROWS(B1:B2)"],
        ["=ROWS(B2:LET(x,B1,x))", "=ROWS(B2:B1)"],
        ["=COLUMNS(LET(x,B1,y,x,y):B2)", "=COLUMNS(B1:B2)"],
        ["=ROWS(LET(x,A2,B1):B2)", "=ROWS(B1:B2)"],
        ["=ROWS(LET(x,B1:B2,x):B2)", "=ROWS(B1:B2:B2)"],
      ].forEach(([formula = "", written = ""]) => assert.deepEqual(firstRow(formula, b1), firstRow(written, b1), `${formula} beside ${b1}`));
      assert.deepEqual(firstRow("=ROWS(LET(x,B1,x):B2)", b1)[0], 2, b1);
    }));

  it("loops where the reference written reads the cell's value", () =>
    DEPENDING.forEach((b1) => assert.deepEqual(firstRow("=SUM(LET(x,B1,x):B2)", b1), firstRow("=SUM(B1:B2)", b1), b1)));
});

describe("a formula outside the plain ones", () => {
  // Each still reads the cell to compare, as before, so B1 depending on A1 loops.
  const OUTSIDE_FORMULAS = [
    "=ROWS(LET(x,B1,x):B2)+0*RAND()",
    "=ROWS(LET(x,B1,x):B2)+0*NOW()",
    "=ROWS(LET(x,B1,x):B2)+LAMBDA(q,q)(0)",
    "=SUM(MAP({1},LAMBDA(q,ROWS(LET(x,B1,x):B2))))",
    "=ROWS(LET(x,B1,x):B2)+0*DSUM(A2:B2,1,A2:B2)",
    '=ROWS(LET(x,B1,x):B2)+0*LEN("é")',
  ];
  const OUTSIDE_PLACEMENTS = [
    // Placements other than a whole argument of a plain reader, beside one cell, with only plain readers around.
    "=ROWS(LET(x,B1,x):B2 B2:C2)",
    "=ROWS(LET(x,B1,x):B2)+COUNT(IF(TRUE,A2:IFERROR(B2,B2),0))",
    "=ROWS(IF(TRUE,LET(x,B1,x):B2,0))",
    "=ROW(LET(x,B1,x):B2)",
    "=ROWS(LET(x,$B$1,x):B2)",
    // More than one range operator beside a call: a sibling chain would be read otherwise than the written formula reads it.
    "=COUNTA(LET(x,B1,x):B2,IF(TRUE,A2:IFERROR(B2,B2),0))",
  ];

  it("reads the LET's cell as before", () =>
    [...OUTSIDE_FORMULAS, ...OUTSIDE_PLACEMENTS].forEach((formula) => assert.deepEqual(firstRow(formula, "=A1*0+1")[0], "#REF!", formula)));

  it("still answers as the reference written in place where nothing depends on the formula", () =>
    OUTSIDE_FORMULAS.forEach((formula) => assert.deepEqual(firstRow(formula, "7"), firstRow(formula.replace("LET(x,B1,x)", "B1"), "7"), formula)));
});

describe("a cell formula writing a whole row or column", () => {
  // The evaluator bounds it to the sheet's data before the LET is read, probing cells there, so it reads as before.
  const sheet = (formula: string): CellValue[] => {
    const data = [
      [{ v: formula }, { v: "" }, { v: "" }],
      [{ v: 1 }, { v: "=NA()" }, { v: 3 }],
    ];
    return new SpreadsheetEngine().calculate({ name: "S", data }).data[0] ?? [];
  };

  it("reads the LET as before, not as the bounded reference", () => {
    assert.deepEqual(sheet("=COLUMNS(LET(x,2:2,x):B2)")[0], "#VALUE!");
    assert.deepEqual(sheet("=ROWS(LET(x,A:A,y,B2,y):B2)")[0], "#N/A");
  });
});

describe("a LET whose name is spaced from its bracket", () => {
  it("is no call, as the evaluator reads it", () => assert.deepEqual(firstRow("=ROWS(LET (x,B1,x):B2)", "7")[0], firstRow("=LET (x,B1,x)", "7")[0]));
});

describe("a catcher range end naming a cell that depends on the formula", () => {
  it("reads the cell to decide what it catches, as its IF spelling does", () =>
    DEPENDING.forEach((b1) => {
      assert.deepEqual(firstRow("=ROWS(IFNA(B1,A2):B2)", b1), firstRow("=ROWS(IF(ISNA(B1),A2,B1):B2)", b1), b1);
      assert.deepEqual(firstRow("=ROWS(IFERROR(B1,A2):B2)", b1), firstRow("=ROWS(IF(ISERROR(B1),A2,B1):B2)", b1), b1);
    }));
});

const baseSeed = Number(process.env["LET_UNREAD_SEED"] ?? Date.now() % 1_000_000);
const CELLS = ["B1", "B2", "C1", "C2", "A2", "A1"];
const VALUES = ["1", "", "t", "=1/0", "=NA()", "=A1*0+1", "=A1+1", "=C2", "5"];
const READERS = ["ROWS(#)", "COLUMNS(#)", "SUM(#)", "COUNT(#)", "COUNTA(#)", "AVERAGE(#)", "MIN(#)", "MAX(#)", "#"];
const SAMPLES = 60;
// B1, C1, A2 and B2 beside the formula in A1.
const GRID_CELLS = 4;

describe(`a generated plain LET range end (seed ${baseSeed})`, () => {
  it("answers as its reference written in place, on every cell of the sheet", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: SAMPLES }, () => {
      const [target, other, reader] = [pick(random, CELLS), pick(random, CELLS), pick(random, READERS)];
      const ends = random() < 0.5 ? [`LET(x,${target},x):${other}`, `${target}:${other}`] : [`${other}:LET(x,${target},x)`, `${other}:${target}`];
      const grid = Array.from({ length: GRID_CELLS }, () => pick(random, VALUES));
      const sheet = (formula: string): CellValue[][] => {
        const data = [
          [{ v: formula }, { v: grid[0] }, { v: grid[1] }],
          [{ v: grid[2] }, { v: grid[3] }, { v: 2 }],
        ];
        return new SpreadsheetEngine().calculate({ name: "S", data }).data;
      };
      const [formula, written] = ends.map((end) => `=${reader.replace("#", end)}`);
      assert.deepEqual(sheet(formula ?? ""), sheet(written ?? ""), `${formula} over ${JSON.stringify(grid)}`);
    });
  });
});
