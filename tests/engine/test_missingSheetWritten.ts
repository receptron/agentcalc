import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mayNameMissingSheet } from "../../src/engine/functions/missingSheetWritten.ts";

const SHEETS = ["S", "My Sheet"];

describe("mayNameMissingSheet", () => {
  it("is false for text naming only sheets the workbook has, or none", () => {
    ["A1", "IF(TRUE,A1)", "S!A1:A4", "s!A1", "IF(TRUE,'My Sheet'!A1,S!B1)", '"Missing!A1"', 'LEN("x!y")', ""].forEach((text) =>
      assert.equal(mayNameMissingSheet(text, SHEETS), false, text),
    );
  });

  it("is true for a missing sheet written anywhere, or an INDIRECT call", () => {
    ["Missing!A1", "IF(TRUE,A1,Missing!A1)", "'No Sheet'!A1", 'IFERROR(INDIRECT("S!A1"),A1)', "indirect(A1)", "IF(TRUE,A1)!A1"].forEach((text) =>
      assert.equal(mayNameMissingSheet(text, SHEETS), true, text),
    );
  });

  it("checks no sheet name when the workbook's sheets are not known, INDIRECT still counting", () => {
    assert.equal(mayNameMissingSheet("Missing!A1", undefined), false);
    assert.equal(mayNameMissingSheet('INDIRECT("A1")', undefined), true);
  });
});
