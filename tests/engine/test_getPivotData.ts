// GETPIVOTDATA (#1107): Excel's recorded answers over cells in no pivot table, Microsoft's and Google's
// documented examples over a pivot built from data of their shape, and what a pivot draws and reads.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answerInGrid } from "./recordedExcelCases.ts";
import { calculatedP, calculatedSheet, pivotSheets, SALES } from "./pivotWorkbook.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const GRID_SIZE = 10;
const FORMULA_AT = { row: 9, col: 9 };

// Mac ja-JP and en-US Excel 365, as recorded in formulon's oracle goldens (Apache-2.0, https://github.com/libraz/formulon).
const ERROR_SETUP = { A1: '="a"+1', A2: "=NA()", A3: "=1/0" };
const NUMBER_SETUP = { ...ERROR_SETUP, B1: 1, B2: 2, B3: 4 };
const RECORDED: { formula: string; setup: Record<string, string | number>; expect: string }[] = [
  { formula: '=GETPIVOTDATA("amount", A1)', setup: {}, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",B1,"f","v")', setup: { B1: 1, B2: 2, B3: 4 }, expect: "#REF!" },
  { formula: '=GETPIVOTDATA(A1,B1,"f","v")', setup: NUMBER_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA(A2,B1,"f","v")', setup: NUMBER_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA(A3,B1,"f","v")', setup: NUMBER_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",A1,"f","v")', setup: ERROR_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",A2,"f","v")', setup: ERROR_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",A3,"f","v")', setup: ERROR_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",B1,A1,"v")', setup: NUMBER_SETUP, expect: "#VALUE!" },
  { formula: '=GETPIVOTDATA("Sum",B1,A2,"v")', setup: NUMBER_SETUP, expect: "#N/A" },
  { formula: '=GETPIVOTDATA("Sum",B1,A3,"v")', setup: NUMBER_SETUP, expect: "#DIV/0!" },
  { formula: '=GETPIVOTDATA("Sum",B1,"f",A1)', setup: NUMBER_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",B1,"f",A2)', setup: NUMBER_SETUP, expect: "#REF!" },
  { formula: '=GETPIVOTDATA("Sum",B1,"f",A3)', setup: NUMBER_SETUP, expect: "#REF!" },
  { formula: "=GETPIVOTDATA(H1,H2)", setup: { H1: "=#DIV/0!", H2: "=#NUM!" }, expect: "#REF!" },
  { formula: "=GETPIVOTDATA(1/0,A1)", setup: {}, expect: "#DIV/0!" },
  { formula: "=GETPIVOTDATA(A3,A1)", setup: { A3: "=1/0" }, expect: "#REF!" },
];

const REGION_MONTH_PIVOT = { source: "Data!A1:E8", at: "B2", rows: ["Month", "Product", "Salesperson"], columns: ["Region"], values: ["Sales"] };

/** The answers of formulas written in row 1 of P, beside a pivot of the sales data at B4. */
function answers(formulas: string[], pivot: Record<string, unknown> = {}): CellValue[] {
  return calculatedP({ cells: [formulas], pivots: [{ ...REGION_MONTH_PIVOT, at: "B4", ...pivot }] })[0] ?? [];
}

const codeOrValue = (value: CellValue | undefined): unknown => errorCodeOf(value) ?? value;

describe("GETPIVOTDATA over a cell in no pivot table", () => {
  RECORDED.forEach(({ formula, setup, expect }) => {
    it(`${formula} is ${expect}, as Excel records`, () => assert.equal(errorCodeOf(answerInGrid(setup, formula, GRID_SIZE, FORMULA_AT)), expect));
  });
});

describe("GETPIVOTDATA's documented examples", () => {
  it("reads the grand total by the field's name or caption, and a value by one field or several (Microsoft's shapes)", () => {
    const got = answers([
      '=GETPIVOTDATA("Sales",$B$4)',
      '=GETPIVOTDATA("Sum of Sales",$B$4)',
      '=GETPIVOTDATA("Sales",$B$4,"Month","March")',
      '=GETPIVOTDATA("Sales",$B$4,"Month","March","Product","Produce","Salesperson","Buchanan")',
      '=GETPIVOTDATA("Sales",$B$4,"Product","Beverages","Salesperson","Davolio")',
      '=GETPIVOTDATA("Sales",$B$4,"Region","South","Month","April")',
    ]);
    assert.deepEqual(got.map(codeOrValue), [49325, 49325, 30337, 10201, "#REF!", 12660]);
  });

  it("reads a SUM of caption and several pairs as Sheets writes them (Google's shape)", () => {
    const got = answers(['=GETPIVOTDATA("SUM of Sales",P!B4,"region","north","month","march")']);
    assert.deepEqual(got.map(codeOrValue), [21923]);
  });
});

describe("GETPIVOTDATA over a pivot", () => {
  it("takes any cell of the pivot's drawn area, a range by its top-left cell, and is #REF! just outside it", () => {
    const formulas = [
      '=GETPIVOTDATA("Sales",D9)',
      '=GETPIVOTDATA("Sales",C6:Z99)',
      '=GETPIVOTDATA("Sales",A4)',
      '=GETPIVOTDATA("Sales",B3)',
      '=GETPIVOTDATA("Sales",E99)',
    ];
    assert.deepEqual(answers(formulas).map(codeOrValue), [49325, 49325, "#REF!", "#REF!", "#REF!"]);
  });

  it("reads a pivot on another sheet, and one whose source is on its own sheet", () => {
    const sheets = pivotSheets({ cells: [["x"]], pivots: [{ ...REGION_MONTH_PIVOT, at: "C3" }] });
    const reader = { name: "R", data: [[{ v: '=GETPIVOTDATA("Sales",P!C3,"Region","North")' }]] };
    assert.equal(calculatedSheet([...sheets, reader], "R")[0]?.[0], 28251);
    const own = calculatedP({
      cells: [...SALES, [], ['=GETPIVOTDATA("Sales",G1,"Region","South")']],
      pivots: [{ source: "A1:E8", at: "G1", rows: ["Region"], values: ["Sales"] }],
    });
    assert.equal(own[9]?.[0], 21074);
  });

  it("answers the pivot's function, as the cell holding it shows", () => {
    const got = answers(['=GETPIVOTDATA("Average of Sales",B4,"Region","North")', '=GETPIVOTDATA("Sales",B4,"Region","South","Month","March")'], {
      values: [{ field: "Sales", function: "AVERAGE" }],
    });
    assert.deepEqual(got, [7062.75, 8414]);
  });

  it("follows its source: a changed number changes the pivot and what GETPIVOTDATA reads", () => {
    const changed = SALES.map((row, index) => (index === 1 ? row.slice(0, 4).concat(1) : row));
    const p = calculatedP({ data: changed, cells: [['=GETPIVOTDATA("Sales",B4,"Month","March")']], pivots: [{ ...REGION_MONTH_PIVOT, at: "B4" }] });
    assert.equal(p[0]?.[0], 20137);
  });

  it("answers an error written as data_field, then a field argument's, before reading the pivot, in the order written", () => {
    const got = answers(['=GETPIVOTDATA(1/0,$B$4,NA(),"March")', '=GETPIVOTDATA("Sales",$B$4,NA(),"March")', '=GETPIVOTDATA("Sales",$B$4,"Month",NA())']);
    assert.deepEqual(got.map(codeOrValue), ["#DIV/0!", "#N/A", "#REF!"]);
  });

  it("is #REF! for an odd number of arguments after pivot_table, and over a cell whose anchor something else holds", () => {
    assert.deepEqual(answers(['=GETPIVOTDATA("Sales",B4,"Month")']).map(codeOrValue), ["#REF!"]);
    const blocked = calculatedP({ cells: [['=GETPIVOTDATA("Sales",B4)'], [], [], ["", "=SEQUENCE(3,3)"]], pivots: [{ ...REGION_MONTH_PIVOT, at: "B4" }] });
    assert.equal(errorCodeOf(blocked[0]?.[0]), "#REF!");
  });

  it("is #REF! over a pivot that cannot spill, and draws #SPILL! at its anchor", () => {
    const p = calculatedP({ cells: [['=GETPIVOTDATA("Sales",B4)'], [], [], [], ["", "", "x"]], pivots: [{ ...REGION_MONTH_PIVOT, at: "B4" }] });
    assert.equal(errorCodeOf(p[3]?.[1]), "#SPILL!");
    assert.equal(errorCodeOf(p[0]?.[0]), "#REF!");
  });
});
