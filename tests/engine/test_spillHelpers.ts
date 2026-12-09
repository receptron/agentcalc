// The pure parts of spilling: how an array result is normalized, which formulas may spill, and
// which cells a table fills.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cellsOf, isCellArray, normalizedValue, scalarOf } from "../../src/engine/cellArray.ts";
import { isSoleRangeReference, isSoleReference } from "../../src/engine/spillCandidate.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { spillTargets } from "../../src/engine/spillTargets.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("normalizedValue, scalarOf and cellsOf", () => {
  it("keeps a single value and a rectangular table as they are", () => {
    assert.equal(normalizedValue(3), 3);
    assert.deepEqual(
      normalizedValue([
        [1, 2],
        [3, 4],
      ]),
      [
        [1, 2],
        [3, 4],
      ],
    );
  });

  it("reads a 1×1 table as its cell, an empty one as #VALUE!, and fills a ragged one with #N/A", () => {
    assert.equal(normalizedValue([["x"]]), "x");
    assert.equal(normalizedValue([]), VALUE_ERROR);
    assert.equal(normalizedValue([[]]), VALUE_ERROR);
    assert.deepEqual(normalizedValue([[1, 2, 3], [4]]), [
      [1, 2, 3],
      [4, NA_ERROR, NA_ERROR],
    ]);
  });

  it("stands a table of more than one cell for #VALUE! where one value is needed", () => {
    assert.equal(scalarOf([[1, 2]]), VALUE_ERROR);
    assert.equal(scalarOf([[7]]), 7);
    assert.equal(scalarOf(true), true);
  });

  it("lists a table's cells in reading order", () => {
    assert.deepEqual(
      cellsOf([
        [1, 2],
        [3, 4],
      ]),
      [1, 2, 3, 4],
    );
    assert.deepEqual(cellsOf("a"), ["a"]);
    assert.equal(isCellArray([[1]]), true);
    assert.equal(isCellArray("[[1]]"), false);
  });
});

describe("which formulas may spill", () => {
  it("takes a bare range reference, on this sheet or a named one", () => {
    ["A1:B3", " $A$1:$B$3 ", "a1:b3", "A:A", "B:D", "1:3", "Data!A1:B2", "'My Sheet'!A1:B2", "'It''s'!A:A", "基準!A1:B2"].forEach((text) =>
      assert.equal(isSoleRangeReference(text), true, text),
    );
  });

  it("refuses anything more than a range reference", () => {
    ["A1", "A1:B3+1", "SUM(A1:B3)", "1+Data!A1:B2", "A1:B", "A:1", "", "(A1:B3)", "A1:B3,C1"].forEach((text) =>
      assert.equal(isSoleRangeReference(text), false, text),
    );
  });

  it("refuses a range with an end that is a logical or past the grid, as the range operator reads them", () => {
    ["TRUE:TRUE", "true:false", "$TRUE:$TRUE", "Data!TRUE:TRUE", "TRUE:B", "XFE:XFE", "0:0", "1048577:1048577", "A1:XFE1", "A1:Sheet2"].forEach((text) => {
      assert.equal(isSoleRangeReference(text), false, text);
      assert.equal(isSoleReference(text), false, text);
    });
  });

  it("tells a reference, to a range or a cell, from anything else", () => {
    ["A1", "$B$2", "Data!C3", "'My Sheet'!A1", "A1:B2"].forEach((text) => assert.equal(isSoleReference(text), true, text));
    ["SORT(A1:A3)", "1+Data!A1", "A1+1", "TRUE", '"A1"'].forEach((text) => assert.equal(isSoleReference(text), false, text));
  });
});

const SOLE_REFERENCE_SEED = Number(process.env["SOLE_REFERENCE_SEED"] ?? Date.now() % 100000);
const GENERATED_TEXTS = 2000;
const LETTERS = 26;
const BEFORE_A = "A".charCodeAt(0) - 1;
const ENDS = [
  "A",
  "b",
  "$C",
  "XFD",
  "XFE",
  "TRU",
  "TRUE",
  "true",
  "$FALSE",
  "ABCD",
  "1",
  "$3",
  "0",
  "1048576",
  "1048577",
  "A1",
  "$b$2",
  "XFD1048576",
  "XFE1",
  "A0",
];
const SHEETS = ["", "Data!", "'My Sheet'!"];

/** What an end is, told without the engine: a column, a row or a cell, and whether it lies on the grid. */
function endOf(text: string): { kind: "column" | "row" | "cell"; onGrid: boolean } | null {
  const match = /^\$?([A-Z]*)\$?(\d*)$/i.exec(text);
  const [letters = "", digits = ""] = match?.slice(1) ?? [];
  if (match === null || (letters === "" && digits === "")) return null;
  const column = [...letters.toUpperCase()].reduce((sum, letter) => sum * LETTERS + letter.charCodeAt(0) - BEFORE_A, 0);
  const row = Number(digits);
  const logical = /^(?:TRUE|FALSE)$/i.test(letters) && digits === "";
  const onGrid = !logical && (letters === "" || column <= EXCEL_COLUMNS) && (digits === "" || (row >= 1 && row <= EXCEL_ROWS));
  return { kind: letters === "" ? "row" : digits === "" ? "column" : "cell", onGrid };
}

describe(`which texts are a range reference: generated (SOLE_REFERENCE_SEED=${SOLE_REFERENCE_SEED})`, () => {
  it("a pair of ends is a range only when both are of one kind and on the grid, no logical among them", () => {
    const random = seededRandom(SOLE_REFERENCE_SEED);
    Array.from({ length: GENERATED_TEXTS }, () => [pick(random, SHEETS), pick(random, ENDS), pick(random, ENDS)] as const).forEach(([sheet, first, second]) => {
      const [left, right] = [endOf(first), endOf(second)];
      const expected = left !== null && right !== null && left.kind === right.kind && left.onGrid && right.onGrid;
      const text = `${sheet}${first}:${second}`;
      assert.equal(isSoleRangeReference(text), expected, `${text} (SOLE_REFERENCE_SEED=${SOLE_REFERENCE_SEED})`);
    });
  });
});

describe("spillTargets", () => {
  it("lists every cell of the table but the anchor, placed from it", () => {
    assert.deepEqual(
      spillTargets({ row: 2, col: 1 }, [
        [1, 2],
        [3, 4],
      ]),
      [
        { row: 2, col: 2, value: 2 },
        { row: 3, col: 1, value: 3 },
        { row: 3, col: 2, value: 4 },
      ],
    );
    assert.deepEqual(spillTargets({ row: 0, col: 0 }, [[1]]), []);
  });
});
