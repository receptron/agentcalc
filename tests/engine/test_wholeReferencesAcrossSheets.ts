// Whole references to sheets of different heights pair cell for cell, as Excel's whole references
// all span the full axis. Each generated formula answers as the same formula written out to the
// height of the tallest sheet it names (the width of the widest for whole rows), and, where the function reads a
// full column at once, as the formula written out to the last row of the grid. Rerun one seed with
// WHOLE_ACROSS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { cellAt } from "./cellAccess.ts";
import { seededRandom } from "./seededRandom.ts";
import { pairedFormula, pairedSheets } from "./wholeReferenceGenerator.ts";

const AT_ONCE = { timeout: 20_000 };
const baseSeed = Number(process.env.WHOLE_ACROSS_SEED ?? Date.now() % 1_000_000);
const WORKBOOKS = 40;
const FORMULAS_PER_WORKBOOK = 12;

/** Each formula's value, one per row of column A on sheet "F", after the data sheets. */
function valuesOn(dataSheets: SheetData[], formulas: string[]): CellValue[] {
  const sheets: SheetData[] = [...dataSheets, { name: "F", data: formulas.map((formula) => [{ v: formula }]) }];
  const formulaSheet = new SpreadsheetEngine().calculateWorkbook(sheets).at(-1);
  assert.ok(formulaSheet, "the formula sheet is calculated");
  return formulas.map((_, row) => cellAt(formulaSheet.data, row, 0));
}

const sheet = (name: string, rows: (number | string | null)[][]): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });
const TALL = sheet("P", [[1, 5], [2, 6], [3, 7], [4]]);
const SHORT = sheet("Q", [[10, 20, 30], [20], [30]]);

describe("whole references to sheets of different heights", () => {
  it("pair as Excel's full columns and rows do", () => {
    const formulas = ["=SUMPRODUCT(P!A:A,Q!A:A)", "=SUMXMY2(P!A:A,Q!A:A)", '=SUMIFS(P!A:A,Q!A:A,">0")', "=CORREL(P!A:A,Q!A:A)", "=SUM(P!A:A*Q!A:A)"];
    assert.deepEqual(
      valuesOn([TALL, SHORT], [...formulas, "=XLOOKUP(2,P!A:A,Q!A:A)", "=SUMPRODUCT(P!A:B,Q!A:B)", "=SUMPRODUCT(P!1:1,Q!1:1)"]),
      [140, 1134, 6, 1, 140, 20, 240, 110],
    );
  });

  it("give a whole reference read for its size the grid's size, and its cells its own sheet's", () => {
    assert.deepEqual(valuesOn([TALL, SHORT], ["=ROWS(Q!A:A)", "=COLUMNS(P!1:1)", "=SUM(Q!A:A)"]), [EXCEL_ROWS, EXCEL_COLUMNS, 60]);
  });
});

describe(`whole references across sheets over generated workbooks (seed ${baseSeed})`, () => {
  it("answer as the formula written out to the tallest sheet they name, or the widest", AT_ONCE, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: WORKBOOKS }).forEach((_, index) => {
      const { sheets, heights, widths } = pairedSheets(random);
      const formulas = Array.from({ length: FORMULAS_PER_WORKBOOK }, () => pairedFormula(random));
      const written = formulas.map(({ writtenTo, byRows, sheets: named }) =>
        writtenTo(Math.max(...named.map((name) => (byRows ? widths : heights)[name] ?? 1))),
      );
      const wholes = formulas.map(({ whole }) => whole);
      assert.deepEqual(valuesOn(sheets, wholes), valuesOn(sheets, written), `seed ${baseSeed} workbook ${index}: ${wholes.join(" ")}`);
    });
  });

  it("answer as the formula written out to the last row of the grid, where it is read at once", AT_ONCE, () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: WORKBOOKS }).forEach((_, index) => {
      const { sheets } = pairedSheets(random);
      const formulas = Array.from({ length: FORMULAS_PER_WORKBOOK }, () => pairedFormula(random)).filter(({ sparse }) => sparse);
      const wholes = formulas.map(({ whole }) => whole);
      const full = formulas.map(({ writtenTo }) => writtenTo(EXCEL_ROWS));
      assert.deepEqual(valuesOn(sheets, wholes), valuesOn(sheets, full), `seed ${baseSeed} workbook ${index}: ${wholes.join(" ")}`);
    });
  });
});
