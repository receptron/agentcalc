// The grand-total columns a pivot draws where PIVOTBY leaves them blank (#1386): which layouts need them,
// and the formula that puts each value field's row totals into the drawn table's last columns.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { grandTotalsFilled, leavesGrandTotalsBlank } from "../../src/engine/pivotGrandTotals.ts";
import { calculatedSheet } from "./pivotWorkbook.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";

/** What `=LET(<tail>)` answers for the table and GROUPBY answers given as formulas, errors by their code. */
function filled(table: string, totals: string[]): unknown[][] {
  const tail = grandTotalsFilled(table, totals);
  const sheet = calculatedSheet([{ name: "Q", data: [[{ v: `=LET(${tail.bindings}${tail.result})` }]] }], "Q");
  return sheet.map((row) => row.map((cell) => errorCodeOf(cell) ?? cell));
}

// A PIVOTBY answer with two value fields under one column field: its grand-total columns blank.
const PIVOTBY = '{"","Quarter","","","";"","Q1","Q1","合計","合計";"Region","Sales","Qty","Sales","Qty";"East",1,2,"","";"合計",1,2,"",""}';
const SALES = '{"Region","Sales";"East",10;"合計",10}';
const QTY = '{"Region","Qty";"East",20;"合計",20}';

describe("leavesGrandTotalsBlank", () => {
  it("holds for column fields and several value fields", () => {
    assert.equal(leavesGrandTotalsBlank({ columns: ["Quarter"], values: ["Sales", "Qty"] }), true);
    assert.equal(leavesGrandTotalsBlank({ columns: ["Quarter", "Product"], values: ["Sales", "Sales", "Qty"] }), true);
  });

  it("does not hold for one value field, or for no column field (PIVOTBY or GROUPBY draws the totals)", () => {
    assert.equal(leavesGrandTotalsBlank({ columns: ["Quarter"], values: ["Sales"] }), false);
    assert.equal(leavesGrandTotalsBlank({ columns: [], values: ["Sales", "Qty"] }), false);
    assert.equal(leavesGrandTotalsBlank({ columns: [], values: [] }), false);
    assert.equal(leavesGrandTotalsBlank({ columns: ["Quarter"], values: [] }), false);
  });
});

describe("grandTotalsFilled", () => {
  it("puts each value field's row totals below the last columns' headers, every other cell kept", () => {
    assert.deepEqual(filled(PIVOTBY, [SALES, QTY]), [
      ["", "Quarter", "", "", ""],
      ["", "Q1", "Q1", "合計", "合計"],
      ["Region", "Sales", "Qty", "Sales", "Qty"],
      ["East", 1, 2, 10, 20],
      ["合計", 1, 2, 10, 20],
    ]);
  });

  it("keeps a total that is an error, as the GROUPBY answers it", () => {
    const failing = '{"Region","Sales";"East",#DIV/0!;"合計",#DIV/0!}';
    assert.deepEqual(filled(PIVOTBY, [failing, QTY]).slice(3), [
      ["East", 1, 2, "#DIV/0!", 20],
      ["合計", 1, 2, "#DIV/0!", 20],
    ]);
  });

  it("leaves a table that is one error that error alone", () => {
    assert.deepEqual(filled("#VALUE!", [SALES, QTY]), [["#VALUE!"]]);
    assert.deepEqual(filled("NA()", ["NA()", "NA()"]), [["#N/A"]]);
  });
});
