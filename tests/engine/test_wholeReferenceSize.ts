// A whole reference answered from the grid's size alone (ROWS, COLUMNS, COUNTBLANK, INDEX at a written
// position, OFFSET moved by a written step) spans the whole grid, as Excel's does; one whose cells are
// read keeps its sheet's data. Generated formulas answer as the same formula written out to the whole
// grid, time-bound; rerun one seed with WHOLE_SIZE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { laterArguments, readsGridSize, withoutGrouping, type WholeAxis } from "../../src/engine/gridSizedReading.ts";
import { boundWholeReferences, type ExtentOf } from "../../src/engine/wholeReferences.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { cellAt } from "./cellAccess.ts";
import { seededRandom } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { gridSizedFormula, sparseSheets } from "./wholeSizeGenerator.ts";

const COLUMN: WholeAxis = { byRows: false, oneLine: true };
const ROW: WholeAxis = { byRows: true, oneLine: true };
const ROWS_PAIR: WholeAxis = { byRows: true, oneLine: false };

describe("laterArguments", () => {
  it("reads the arguments after the reference up to the call's closing bracket", () => {
    assert.deepEqual(laterArguments(",10)"), ["10"]);
    assert.deepEqual(laterArguments(" , 2 , 3 )+1"), ["2", "3"]);
    assert.deepEqual(laterArguments(",MATCH(1,B:B,0),{1,2})"), ["MATCH(1,B:B,0)", "{1,2}"]);
    assert.deepEqual(laterArguments(",,)"), ["", ""]);
    assert.deepEqual(laterArguments(",'a,b'!A1)"), ["'a,b'!A1"]);
  });

  it("is null where no argument follows or the call does not close", () => {
    [")", "", "+1,2)", ",2", ",(2)", "x,2)"].forEach((after) => assert.equal(laterArguments(after), null, after));
  });
});

describe("withoutGrouping", () => {
  it("takes off brackets that only group the reference, on both sides", () => {
    assert.deepEqual(withoutGrouping("ROWS((", "))"), ["ROWS(", ")"]);
    assert.deepEqual(withoutGrouping("INDEX( ( (", ") ),10)"), ["INDEX(", ",10)"]);
    assert.deepEqual(withoutGrouping("ROWS(", ")"), ["ROWS(", ")"]);
    assert.deepEqual(withoutGrouping("SUM(1,", ")"), ["SUM(1,", ")"]);
  });

  it("is null where a bracket opened before the reference does not close right after it", () => {
    [
      ["ROWS(((", ")+1)"],
      ["INDEX((", ",B:B),1)"],
      ["ROWS((", "+1))"],
    ].forEach(([before = "", after = ""]) => assert.equal(withoutGrouping(before, after), null, `${before}…${after}`));
  });
});

describe("readsGridSize", () => {
  it("reads the sole argument of ROWS, COLUMNS and COUNTBLANK for the grid's size", () => {
    ["ROWS(", "=COLUMNS(", "1+countblank( ", "SUM(ROWS("].forEach((before) => assert.equal(readsGridSize(before, ")", COLUMN), true, before));
    assert.equal(readsGridSize("ROWS((", "))", COLUMN), true);
    assert.equal(readsGridSize("INDEX((", "),10)", COLUMN), true);
  });

  it("reads INDEX's reference for the grid where the position along its span is written", () => {
    assert.equal(readsGridSize("INDEX(", ",10)", COLUMN), true);
    assert.equal(readsGridSize("INDEX(", ",1E1,0)", COLUMN), true);
    assert.equal(readsGridSize("INDEX(", ",-2)", COLUMN), true);
    assert.equal(readsGridSize("INDEX(", ",5)", ROW), true);
    assert.equal(readsGridSize("INDEX(", ",1,5)", ROW), true);
    assert.equal(readsGridSize("INDEX(", ",0)", ROWS_PAIR), true);
  });

  it("reads OFFSET's reference for the grid where it moves off its span by a written step at its own size", () => {
    assert.equal(readsGridSize("OFFSET(", ",1,0)", COLUMN), true);
    assert.equal(readsGridSize("OFFSET(", ",-3,2,)", COLUMN), true);
    assert.equal(readsGridSize("OFFSET(", ",0,2)", ROW), true);
  });

  it("reads TRIMRANGE's range as the call is read, so an edge the call keeps stays at the grid's end", () => {
    assert.equal(readsGridSize("ROWS(TRIMRANGE(", ",1))", COLUMN), true);
    assert.equal(readsGridSize("ROWS(TRIMRANGE(", "))", COLUMN), true);
    assert.equal(readsGridSize("COLUMNS(trimrange( ", ",1,1))", ROW), true);
    assert.equal(readsGridSize("ROWS((TRIMRANGE(", ",1)))", COLUMN), true);
    assert.equal(readsGridSize("INDEX(TRIMRANGE(", ",1),10)", COLUMN), true);
    assert.equal(readsGridSize("SUM(TRIMRANGE(", ",1))", COLUMN), false);
    assert.equal(readsGridSize("TRIMRANGE(", ",1)", COLUMN), false);
    assert.equal(readsGridSize("ROWS(TRIMRANGE(", ",1)+1)", COLUMN), false);
    assert.equal(readsGridSize("ROWS(TRIMRANGE(", ",1", COLUMN), false);
    assert.equal(readsGridSize("ROWS(XTRIMRANGE(", ",1))", COLUMN), false);
  });

  it("reads the data where a whole line could be picked, built cell by cell", () => {
    const cases: [string, string, WholeAxis][] = [
      ["INDEX(", ",0)", COLUMN],
      ["INDEX(", ",0.5,1)", COLUMN],
      ["INDEX(", ",MATCH(1,B:B,0))", COLUMN],
      ["INDEX(", ",,1)", COLUMN],
      ["INDEX(", ",1,0)", ROW],
      ["INDEX(", ",0)", ROW],
      ["OFFSET(", ",0,1)", COLUMN],
      ["OFFSET(", ",A1,0)", COLUMN],
      ["OFFSET(", ",2,0,3)", COLUMN],
      ["OFFSET(", ",1,0)", ROW],
      ["OFFSET(", ",0,2,,4)", ROW],
    ];
    cases.forEach(([before, after, axis]) => assert.equal(readsGridSize(before, after, axis), false, `${before}…${after}`));
  });

  it("reads the data everywhere else, malformed calls included", () => {
    const cases: [string, string][] = [
      ["SUM(", ")"],
      ["ROWS(", ",1)"],
      ["ROWS(", "+1)"],
      ["XROWS(", ")"],
      ["A.ROWS(", ")"],
      ["ROWS((", "),1)"],
      ["INDEX(", ")"],
      ["INDEX(", ",10"],
      ["MYINDEX(", ",10)"],
      ["", ""],
    ];
    cases.forEach(([before, after]) => assert.equal(readsGridSize(before, after, COLUMN), false, `${before}…${after}`));
  });
});

describe("boundWholeReferences where the grid's size is read", () => {
  const extentOf: ExtentOf = (name) => (name === "Nope" ? null : { rows: 3, columns: 4 });
  const bound = (formula: string): string => boundWholeReferences(formula, extentOf);

  it("writes the reference out to the whole grid, and the rest to the data as before", () => {
    assert.equal(bound("ROWS(A:A)"), "ROWS(A1:A1048576)");
    assert.equal(bound("COLUMNS(Data!2:3)"), "COLUMNS(Data!A2:XFD3)");
    assert.equal(bound("INDEX(B:C,10,2)+SUM(B:B)"), "INDEX(B1:C1048576,10,2)+SUM(B1:B3)");
    assert.equal(bound("OFFSET(1:1,0,1)"), "OFFSET(A1:XFD1,0,1)");
    assert.equal(bound("INDEX(A:A,0)+OFFSET(A:A,0,1)"), "INDEX(A1:A3,0)+OFFSET(A1:A3,0,1)");
  });

  it("leaves a missing sheet and a literal as written", () => {
    assert.equal(bound("ROWS(Nope!A:A)"), "ROWS(Nope!A:A)");
    assert.equal(bound('ROWS("A:A")'), 'ROWS("A:A")');
  });
});

describe("whole references read for the grid's size, against Excel's recorded answers", () => {
  recordedCases("whole-reference-size-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

/** Each formula's value, one per row of column A on sheet "F", after the data sheets. */
function valuesOn(dataSheets: SheetData[], formulas: string[]): CellValue[] {
  const sheets: SheetData[] = [...dataSheets, { name: "F", data: formulas.map((formula) => [{ v: formula }]) }];
  const formulaSheet = new SpreadsheetEngine().calculateWorkbook(sheets).at(-1);
  assert.ok(formulaSheet, "the formula sheet is calculated");
  return formulas.map((_, row) => cellAt(formulaSheet.data, row, 0));
}

describe("whole references in a sheet, read for the grid's size", () => {
  const data: SheetData = { name: "P", data: [[{ v: 1 }, { v: 5 }], [{ v: 2 }, { v: 6 }], [{ v: 3 }], [{ v: 4 }]] };

  it("answer as Excel does", () => {
    const formulas = ["=ROWS(P!A:A)", "=COLUMNS(P!1:1)", "=COUNTBLANK(P!A:A)", "=INDEX(P!A:A,10)", "=INDEX(P!1:1,5)", "=OFFSET(P!A:A,1,0)"];
    assert.deepEqual(valuesOn([data], formulas), [EXCEL_ROWS, EXCEL_COLUMNS, EXCEL_ROWS - 4, 0, 0, "#REF!"]);
  });

  it("keep a whole line INDEX or OFFSET could pick, and the cells read, to the data", () => {
    assert.deepEqual(valuesOn([data], ["=SUM(INDEX(P!A:B,0,2))", "=SUM(OFFSET(P!A:A,0,1))", "=ROWS(OFFSET(P!A:A,0,1))", "=SUM(P!A:A)"]), [11, 11, 4, 10]);
  });
});

const AT_ONCE = { timeout: 20_000 };
const baseSeed = Number(process.env.WHOLE_SIZE_SEED ?? Date.now() % 1_000_000);
const WORKBOOKS = 40;
const FORMULAS_PER_WORKBOOK = 10;

describe(`whole references read for the grid's size over generated sparse workbooks (seed ${baseSeed})`, () => {
  it("answer as the formula written out to the whole grid", AT_ONCE, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: WORKBOOKS }).forEach((_, index) => {
      const sheets = sparseSheets(random);
      const formulas = Array.from({ length: FORMULAS_PER_WORKBOOK }, () => gridSizedFormula(random));
      const wholes = formulas.map(({ whole }) => whole);
      assert.deepEqual(
        valuesOn(sheets, wholes),
        valuesOn(
          sheets,
          formulas.map(({ full }) => full),
        ),
        `seed ${baseSeed} workbook ${index}: ${wholes.join(" ")}`,
      );
    });
  });
});
