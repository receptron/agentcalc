// Structured references written as the A1 references Excel resolves them to. The expected references for tblIncome and
// Table1 are the ones IronCalc's parser tests (base/src/expressions/parser/tests/test_tables.rs) write for the same tables.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withStructuredReferences, type FormulaCell } from "../../src/engine/structuredReferences.ts";
import { tableSetOf } from "../../src/engine/tables.ts";
import type { TableSpec } from "../../src/engine/types.ts";

/** The tables `specs` define on "Sheet One", whose first row holds `headers` from column A. */
function tablesOf(headers: string[], specs: TableSpec[]) {
  return tableSetOf([{ name: "Sheet One", tables: specs, data: [headers.map((v) => ({ v }))] }]).tables;
}

const income = tablesOf(["Jan", "Feb", "Mar", "Apr", "Dec", "Year"], [{ name: "tblIncome", range: "A1:F3" }]);
const withTotals = tablesOf(["Item", "Amount", "Double"], [{ name: "Table1", range: "A1:C5", totalsRow: true }]);
const withoutTotals = tablesOf(["Item", "Amount", "Double"], [{ name: "Table1", range: "A1:C4" }]);

const at = (row: number, col: number, sheet = "Sheet One"): FormulaCell => ({ sheet, row, col });

describe("a structured reference", () => {
  it("is the A1 reference IronCalc writes for it", () => {
    assert.equal(withStructuredReferences("SUM(tblIncome[[#This Row],[Jan]:[Dec]])", income, at(1, 5)), "SUM(A2:E2)");
    assert.equal(withStructuredReferences("SUBTOTAL(109, tblIncome[Jan])", income, at(3, 0)), "SUBTOTAL(109, A2:A3)");
    assert.equal(withStructuredReferences("SUBTOTAL(109, tblIncome[Jan])", income, at(3, 0, "Second Sheet")), "SUBTOTAL(109, 'Sheet One'!A2:A3)");
    assert.equal(withStructuredReferences("SUM(Table1[[#Headers],[#Data],[Amount]])", withTotals, at(0, 5)), "SUM(B1:B4)");
    assert.equal(withStructuredReferences("SUM(Table1[[#Data],[#Totals],[Amount]])", withTotals, at(0, 5)), "SUM(B2:B5)");
    assert.equal(withStructuredReferences("COUNTA(Table1[[#Headers],[#Data],[Item]:[Amount]])", withTotals, at(0, 5)), "COUNTA(A1:B4)");
    assert.equal(withStructuredReferences("SUM(Table1[[#Data],[#Totals],[Amount]])", withoutTotals, at(0, 5)), "SUM(B2:B4)");
  });

  it("names each part of the table by its items", () => {
    const cases: [string, string][] = [
      ["Table1", "A2:C4"],
      ["Table1[]", "A2:C4"],
      ["Table1[#Data]", "A2:C4"],
      ["Table1[#All]", "A1:C5"],
      ["Table1[#Headers]", "A1:C1"],
      ["Table1[#Totals]", "A5:C5"],
      ["Table1[[#Totals],[Amount]]", "B5"],
      ["Table1[[#Headers],[Double]]", "C1"],
      ["Table1[[#All],[Item]:[Amount]]", "A1:B5"],
      ["Table1[[Double]:[Item]]", "A2:C4"],
      ["table1[amount]", "B2:B4"],
    ];
    cases.forEach(([written, expected]) => assert.equal(withStructuredReferences(written, withTotals, at(9, 9)), expected, written));
  });

  it("is #REF! for a totals row the table lacks, a column it lacks, or brackets that do not read", () => {
    assert.equal(withStructuredReferences("Table1[#Totals]", withoutTotals, at(9, 9)), "#REF!");
    assert.equal(withStructuredReferences("SUM(Table1[Price])", withTotals, at(9, 9)), "SUM(#REF!)");
    assert.equal(withStructuredReferences("Table1[[#Headers],[#Totals]]+1", withTotals, at(9, 9)), "#REF!+1");
  });

  it("is the formula's row with @, and #VALUE! off the data rows", () => {
    assert.equal(withStructuredReferences("Table1[@Amount]*2", withTotals, at(2, 2)), "B3*2");
    assert.equal(withStructuredReferences("[@Amount]*2", withTotals, at(2, 2)), "B3*2");
    assert.equal(withStructuredReferences("SUM(Table1[@])", withTotals, at(3, 7)), "SUM(A4:C4)");
    assert.equal(withStructuredReferences("SUM([@[Item]:[Amount]])", withTotals, at(1, 2)), "SUM(A2:B2)");
    assert.equal(withStructuredReferences("Table1[@Amount]", withTotals, at(0, 1)), "#VALUE!");
    assert.equal(withStructuredReferences("Table1[@Amount]", withTotals, at(4, 1)), "#VALUE!");
    assert.equal(withStructuredReferences("Table1[@Amount]", withTotals, at(2, 1, "Other")), "#VALUE!");
    assert.equal(withStructuredReferences("SUM([Amount])", withTotals, at(4, 1)), "SUM(B2:B4)");
  });

  it("matches a column name whole, its spaces kept, as Excel does", () => {
    const spaced = tablesOf(["the two ", "the"], [{ name: "T", range: "A1:B3" }]);
    assert.equal(withStructuredReferences("SUM(T[[the two ]])", spaced, at(9, 9)), "SUM(A2:A3)");
    assert.equal(withStructuredReferences("SUM(T[the two])", spaced, at(9, 9)), "SUM(#REF!)");
  });
});

describe("a structured reference", () => {
  it("leaves a table's name alone where a LET or LAMBDA in the formula binds it, a structured reference's commas aside", () => {
    const shadowed = ["LET(Table1,99,Table1+1)", "LAMBDA(table1,table1*2)(3)"];
    shadowed.forEach((written) => assert.equal(withStructuredReferences(written, withTotals, at(9, 9)), written, written));
    assert.equal(withStructuredReferences("LET(x,Table1[[#Totals],[Amount]],x*2)", withTotals, at(9, 9)), "LET(x,B5,x*2)");
    assert.equal(withStructuredReferences("SUM(Table1[Amount])+LET(Table1,99,Table1+1)", withTotals, at(9, 9)), "SUM(B2:B4)+LET(Table1,99,Table1+1)");
    assert.equal(withStructuredReferences("LAMBDA(table1,table1+1)(1)+SUM(Table1)", withTotals, at(9, 9)), "LAMBDA(table1,table1+1)(1)+SUM(A2:C4)");
  });

  it("reads a table named like a column as the column where `$` or `:` joins it to a reference", () => {
    const columnNamed = tablesOf(["x", "y"], [{ name: "AB", range: "A1:B3" }]);
    const kept = ["AB$1", "$AB$1", "$AB1+1", "SUM(AB:AB)", "SUM(A:AB)", "SUM(AB : AC)"];
    kept.forEach((written) => assert.equal(withStructuredReferences(written, columnNamed, at(9, 9)), written, written));
    assert.equal(withStructuredReferences("SUM(AB)+AB[y]", columnNamed, at(9, 9)), "SUM(A2:B3)+B2:B3");
  });

  it("leaves text, sheet names, calls, other names' brackets and brackets outside a table alone", () => {
    const kept = [
      '"Table1[Amount]"',
      "'Table1'!A1",
      "[Book.xlsx]S!A1",
      "[1]Data!B2+1",
      "Table1(2)",
      "R[1]C[1]",
      "Sales[Amount]",
      "[@Amount]",
      "Table1x+Table1.y",
      "x.Table1",
    ];
    kept.forEach((written) => assert.equal(withStructuredReferences(written, withTotals, at(9, 9)), written, written));
    assert.equal(withStructuredReferences("[Book.xlsx]S!A1+[Amount]", withTotals, at(2, 2)), "[Book.xlsx]S!A1+B2:B4");
    assert.equal(withStructuredReferences("Table1", new Map(), at(9, 9)), "Table1");
  });
});
