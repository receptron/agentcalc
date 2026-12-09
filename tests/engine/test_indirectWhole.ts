// INDIRECT naming whole columns or rows (#361): `INDIRECT("A:A")`, `INDIRECT("1:1")`, and R1C1's
// `C1`, `R2`, `R[1]`, `C[-1]`, read as the same reference written in the formula, where they were
// #REF!. The generated check: SUM(INDIRECT(text)) is the SUM of the whole reference written out.
// Rerun with INDIRECT_WHOLE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { indirectWholeText } from "../../src/engine/referenceArithmetic.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [
  [1, 10],
  [2, 20],
  [3, 30],
];

describe("indirectWholeText", () => {
  it("reads A1 whole columns and rows, anchors and a sheet prefix included", () => {
    assert.equal(indirectWholeText("A:A", true), "A:A");
    assert.equal(indirectWholeText("$b:$C", true), "B:C");
    assert.equal(indirectWholeText("2:5", true), "2:5");
    assert.equal(indirectWholeText("Data!A:A", true), "Data!A:A");
    assert.equal(indirectWholeText("'My Sheet'!3:3", true), "'My Sheet'!3:3");
  });

  it("reads R1C1 whole rows and columns, absolute, relative and current", () => {
    const current = { row: 3, col: 2 };
    assert.equal(indirectWholeText("C1", false, current), "A:A");
    assert.equal(indirectWholeText("C1:C3", false, current), "A:C");
    assert.equal(indirectWholeText("R2", false, current), "2:2");
    assert.equal(indirectWholeText("R[-1]:R[1]", false, current), "3:5");
    assert.equal(indirectWholeText("C[1]", false, current), "D:D");
    assert.equal(indirectWholeText("R", false, current), "4:4");
  });

  it("is null for whole columns or rows off the sheet", () => {
    assert.equal(indirectWholeText("XFE:XFE", true), null);
    assert.equal(indirectWholeText("0:1", true), null);
    assert.equal(indirectWholeText("1048577:1048577", true), null);
    assert.equal(indirectWholeText("R0", false), null);
    assert.equal(indirectWholeText("C[-16384]", false, { row: 0, col: 0 }), null);
    assert.equal(indirectWholeText("R[1]", false), null);
  });

  it("wraps a relative R1C1 part round the sheet's edge, as Excel does", () => {
    assert.equal(indirectWholeText("C[-1]", false, { row: 0, col: 0 }), "XFD:XFD");
    assert.equal(indirectWholeText("R[1]", false, { row: 1048575, col: 0 }), "1:1");
  });

  it("is undefined for text that names no whole columns or rows", () => {
    ["A1", "A1:B2", "A:B1", "A:A:A", " A:A", "zzz", ""].forEach((text) => assert.equal(indirectWholeText(text, true), undefined, text));
    ["R1C1", "R1:C1", "R1:R2:R3", "C1", "A:A"].forEach((text) => {
      const expected = text === "C1" ? "A:A" : undefined;
      assert.equal(indirectWholeText(text, false), expected, text);
    });
    assert.equal(indirectWholeText("C1", true), undefined);
  });
});

describe("INDIRECT of whole columns and rows", () => {
  it("reads them as the written reference", () => {
    assert.equal(valueBelow(ROWS, '=SUM(INDIRECT("B:B"))'), 60);
    assert.equal(valueBelow(ROWS, '=SUM(INDIRECT("2:3"))'), 55);
    assert.equal(valueBelow(ROWS, '=ROWS(INDIRECT("1:2"))'), 2);
    assert.equal(valueBelow(ROWS, '=COLUMNS(INDIRECT("A:B"))'), 2);
    assert.equal(valueBelow(ROWS, '=COUNTA(INDIRECT("B:B"))'), valueBelow(ROWS, "=COUNTA(B:B)"));
    assert.equal(valueBelow(ROWS, '=SUM(INDIRECT("C2",FALSE))'), 60);
    assert.equal(valueBelow(ROWS, '=SUM(INDIRECT("R[-1]",FALSE))'), 33);
  });

  it("inside a call read piece by piece, and on another sheet", () => {
    assert.equal(valueBelow(ROWS, '=LET(t,"B:B",SUM(INDIRECT(t)))'), 60);
    assert.equal(valueBelow(ROWS, '=IF(TRUE,SUM(INDIRECT("B:B")),0)'), 60);
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "S", data: [[{ v: '=SUM(INDIRECT("Other!A:A"))+SUM(INDIRECT("\'My Sheet\'!1:1"))' }]] },
      { name: "Other", data: [[{ v: 7 }], [{ v: 8 }]] },
      { name: "My Sheet", data: [[{ v: 100 }, { v: 200 }]] },
    ]);
    assert.equal(sheet?.data[0]?.[0], 315);
  });

  it("is #REF! off the sheet or on a sheet that does not exist", () => {
    ['=SUM(INDIRECT("XFE:XFE"))', '=SUM(INDIRECT("0:1"))', '=SUM(INDIRECT("R0",FALSE))', '=SUM(INDIRECT("Nope!A:A"))'].forEach((formula) =>
      assert.equal(valueBelow(ROWS, formula), "#REF!", formula),
    );
  });
});

const baseSeed = Number(process.env["INDIRECT_WHOLE_SEED"] ?? Date.now() % 1_000_000);
const GRID_ROWS = 6;
const GRID_COLUMNS = 5;

/** A whole reference's two ends, in A1 text and R1C1 text, chosen in the grid's rows or columns. */
function generatedWhole(random: () => number): { a1: string; r1c1: string } {
  const isRows = random() < 0.5;
  const size = isRows ? GRID_ROWS : GRID_COLUMNS;
  const [first, last] = [Math.floor(random() * size), Math.floor(random() * size)];
  if (isRows) return { a1: `${first + 1}:${last + 1}`, r1c1: `R${first + 1}:R${last + 1}` };
  return { a1: `${indexToColumn(first + 1)}:${indexToColumn(last + 1)}`, r1c1: `C${first + 2}:C${last + 2}` };
}

describe(`generated whole references (seed ${baseSeed})`, () => {
  it("sum as the reference written out, in A1 style and R1C1 style", () => {
    const random = seededRandom(baseSeed);
    const grid = Array.from({ length: GRID_ROWS }, () => Array.from({ length: GRID_COLUMNS + 1 }, () => Math.floor(random() * 100)));
    Array.from({ length: 60 }).forEach(() => {
      const { a1, r1c1 } = generatedWhole(random);
      const written = valueBelow(grid, `=SUM(${a1})`);
      assert.equal(valueBelow(grid, `=SUM(INDIRECT("${a1}"))`), written, `seed ${baseSeed}: ${a1}`);
      assert.equal(valueBelow(grid, `=SUM(INDIRECT("${r1c1}",FALSE))`), written, `seed ${baseSeed}: ${r1c1}`);
    });
  });
});
