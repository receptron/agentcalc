// A catcher whose first argument is an empty cell written as a one-cell range (`IFNA(A4:A4,0)`) answers the empty
// cell, as the cell written `A4` does: the evaluator hands the catcher on as the reference it chooses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { LOOKUP_ROWS, answersBelowOnS } from "./lookupRows.ts";

// T!A1 is blank.
const OTHER_SHEET = { name: "T", data: [[{ v: null }]] };

/** What each formula answers, one per row below the lookup rows of sheet S. */
function answersOnS(formulas: readonly string[]): CellValue[] {
  return answersBelowOnS(LOOKUP_ROWS, formulas, [OTHER_SHEET]);
}

/** `cell` written as the range from itself to itself, on its sheet. */
const asOneCellRange = (cell: string): string => `${cell}:${cell.slice(cell.lastIndexOf("!") + 1)}`;

describe("an empty cell written as a one-cell range in a catcher's first argument", () => {
  it("answers the empty cell (the issue's rows)", () => {
    const formulas = ["=COUNTA(IFNA(A4:A4,0))", "=ISBLANK(IFNA(A4:A4,0))", "=COUNTA(IFERROR(A4:A4,0))"];
    assert.deepEqual(answersOnS(formulas), [0, true, 0]);
  });

  it("answers as the cell written alone, whatever the catcher and whatever reads it", () => {
    const calls = [(arg: string): string => `IFNA(${arg},0)`, (arg: string): string => `IFERROR(${arg},B1)`];
    const readers = (text: string): string[] => [
      `=COUNTA(${text})`,
      `=ISBLANK(${text})`,
      `=${text}&"!"`,
      `=ROWS(${text})`,
      `=COUNTBLANK(${text})`,
      `=TYPE(${text})`,
    ];
    ["A4", "$A$4", "S!A4", "T!A1", "A1"].forEach((cell) =>
      calls.forEach((call) => assert.deepEqual(answersOnS(readers(call(asOneCellRange(cell)))), answersOnS(readers(call(cell))), call(asOneCellRange(cell)))),
    );
  });

  it("reads a range over several cells as a range", () => {
    assert.deepEqual(answersOnS(["=COUNTA(IFNA(A3:A4,0))", "=ROWS(IFNA(A3:A4,0))"]), [2, 2]);
  });
});
