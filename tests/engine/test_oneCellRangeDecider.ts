// A choosing call whose deciding argument is a range over one cell (`A1:A1`) decides once on that cell's value, as the
// cell written `A1` does, and does not lift over its other arguments. Inside an operation (`A1:A1=1`) the range still
// answers an array, and a range over several cells still lifts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

// A1:A3 hold 1, 2 and #N/A; B1:B2 hold 10 and 20.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
  [{ v: "=NA()" }, { v: null }],
];

/** What each formula answers, one per row below the stored rows of sheet S. */
function answersOnS(formulas: readonly string[]): CellValue[] {
  const data = [...STORED_ROWS, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return formulas.map((_, row) => sheet?.data[STORED_ROWS.length + row]?.[0] ?? null);
}

// Each one-cell range beside the cell reference naming the same cell.
const ONE_CELL_RANGES: (readonly [string, string])[] = [
  ["A1:A1", "A1"],
  ["$A$1:$A$1", "$A$1"],
  ["S!A1:A1", "S!A1"],
  ["A2:A2", "A2"],
  ["A3:A3", "A3"],
];

// Choosing calls with `<r>` the whole of a deciding argument and `<f>` an array or range among the others.
const CHOICES = [
  "IFNA(<r>,<f>)",
  "IFERROR(<r>,<f>)",
  "IFNA( (<r>) ,<f>)",
  "IF(<r>,<f>,0)",
  "CHOOSE(<r>,<f>,5)",
  "SWITCH(<r>,1,<f>,2)",
  "SWITCH(1,<r>,<f>)",
  "IFS(<r>,<f>,TRUE,0)",
];
const FALLBACKS = ["{1,2}", "{1;2}", "B1:B2", "0"];
const READERS = ["SUM", "COUNTA", "ROWS", "COLUMNS", "ISREF"];

describe("a one-cell range in a choosing call's deciding argument", () => {
  it("answers 1 for the issue's catchers, as the cell written A1 does", () => {
    const formulas = ["=SUM(IFNA(A1:A1,{1,2}))", "=SUM(IFERROR(A1:A1,{1,2}))", "=COUNTA(IFNA(A1:A1,{1,2}))", "=COUNTA(IFERROR(A1:A1,{1,2}))"];
    assert.deepEqual(answersOnS(formulas), [1, 1, 1, 1]);
  });

  it("answers as the cell's reference does, in every choosing call and whatever reads it", () => {
    ONE_CELL_RANGES.forEach(([range, cell]) =>
      CHOICES.forEach((choice) =>
        FALLBACKS.forEach((fallback) => {
          const written = (deciding: string): string[] =>
            [choice.replace("<r>", deciding).replace("<f>", fallback)].flatMap((call) => [`=${call}`, ...READERS.map((reader) => `=${reader}(${call})`)]);
          assert.deepEqual(answersOnS(written(range)), answersOnS(written(cell)), `${choice} ${range} ${fallback}`);
        }),
      ),
    );
  });

  it("keeps a choice that picks a reference a reference", () => {
    assert.deepEqual(answersOnS(["=ISREF(IF(A1:A1,B1,0))", "=ISREF(CHOOSE(A1:A1,B1,0))"]), [true, true]);
  });
});

describe("a one-cell range inside an operation in a deciding argument", () => {
  it("still answers an array, so the choice lifts and answers no reference", () => {
    const formulas = ["=SUM(IF(A1:A1=1,{1,2},0))", "=ISREF(IF(A1:A1=1,B1,0))", "=COLUMN(IF(B2:B2<>0,B2:B2))", "=SUM(IFERROR(1/A1:A1,{1,2}))"];
    assert.deepEqual(answersOnS(formulas), [3, false, "#VALUE!", 2]);
  });
});

describe("a one-cell range among the areas of a union in a deciding argument", () => {
  it("still lifts the choice, as on main", () => {
    const formulas = ["=COLUMNS(IFNA((B1,A1:A1,B2),{1,2}))", "=COLUMNS(IFNA((B1,(A1:A1),B2),{1,2}))", "=COLUMNS(IFNA((B1,A1:A1,B2)+0,{1,2}))"];
    assert.deepEqual(answersOnS(formulas), [2, 2, 2]);
  });
});

describe("a range over several cells in a deciding argument", () => {
  it("still lifts the choice over its other arguments", () => {
    assert.deepEqual(answersOnS(["=SUM(IFNA(A1:A2,{1,2}))", "=COUNTA(IFNA(A1:B1,{1,2}))", "=SUM(IF(A1:A2=1,{5;6},0))"]), [6, 2, 5]);
  });
});
