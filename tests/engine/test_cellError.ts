// Text that spells an error code is text unless it was typed into a cell (#717): `="#N/A"-#NULL!` is
// #VALUE!, while a cell holding #N/A as typed stays that error.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cellErrorCode, isTypedCell } from "../../src/engine/cellError.ts";
import { SPREADSHEET_ERRORS, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

describe("cellErrorCode", () => {
  it("is an error value's code, typed or not", () => {
    SPREADSHEET_ERRORS.forEach((code) => {
      assert.equal(cellErrorCode(spreadsheetError(code), true), code);
      assert.equal(cellErrorCode(spreadsheetError(code), false), code);
    });
  });

  it("is the code a typed cell's text spells, and nothing for a calculated text", () => {
    SPREADSHEET_ERRORS.forEach((code) => {
      assert.equal(cellErrorCode(code, true), code);
      assert.equal(cellErrorCode(code, false), null);
    });
  });

  it("is nothing for any other value", () => {
    const others: unknown[] = ["#n/a", " #N/A", "#N/A ", "#N/A!", "#", "", "abc", 0, 1, Number.NaN, true, false, null, undefined, [], {}, ["#N/A"]];
    others.forEach((value) => {
      assert.equal(cellErrorCode(value, true), null, String(value));
      assert.equal(cellErrorCode(value, false), null, String(value));
    });
  });
});

describe("isTypedCell", () => {
  const formulas: Record<string, string> = { A1: '="#N/A"' };
  const formulaAt = (ref: string): string | null => formulas[ref] ?? null;

  it("is true for a cell no formula answers, false for one a formula answers", () => {
    assert.equal(isTypedCell("A2", { cellFormula: formulaAt }), true);
    assert.equal(isTypedCell("A1", { cellFormula: formulaAt }), false);
  });

  it("asks the answering formula first, so a spilled-into cell is calculated", () => {
    const spilled = (ref: string): string | null => (ref === "B2" ? "={1;2}" : null);
    assert.equal(isTypedCell("B2", { answeringFormula: spilled, cellFormula: formulaAt }), false);
    assert.equal(isTypedCell("A1", { answeringFormula: spilled, cellFormula: formulaAt }), true);
  });

  it("is false when there is no cell, true when nothing can tell a formula", () => {
    assert.equal(isTypedCell(null, { cellFormula: formulaAt }), false);
    assert.equal(isTypedCell("A1", {}), true);
  });
});
