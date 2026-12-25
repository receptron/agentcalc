import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { writesBracket, writesMissingSheet } from "../../src/engine/functions/missingSheetWritten.ts";

const SHEETS = ["S", "My Sheet"];

describe("writesMissingSheet", () => {
  it("is false for text naming only sheets the workbook has, or none", () => {
    ["A1", "IF(TRUE,A1)", "S!A1:A4", "s!A1", "IF(TRUE,'My Sheet'!A1,S!B1)", '"Missing!A1"', 'INDIRECT("Missing!A1")', ""].forEach((text) =>
      assert.equal(writesMissingSheet(text, SHEETS), false, text),
    );
  });

  it("is true for a missing sheet written anywhere, or anything else before a !", () => {
    ["Missing!A1", "IF(TRUE,A1,Missing!A1)", "'No Sheet'!A1", "IF(TRUE,A1)!A1"].forEach((text) => assert.equal(writesMissingSheet(text, SHEETS), true, text));
  });

  it("checks nothing when the workbook's sheets are not known", () => {
    assert.equal(writesMissingSheet("Missing!A1", undefined), false);
  });
});

describe("writesBracket", () => {
  it("finds another workbook's bracket, and not one inside text", () => {
    ["IF(TRUE,A1,[1]S!A1)", "[Book.xlsx]S!A1"].forEach((text) => assert.equal(writesBracket(text), true, text));
    ['IF(TRUE,A1,"[1]S!A1")', "IF(TRUE,A1,S!A1)", ""].forEach((text) => assert.equal(writesBracket(text), false, text));
  });
});
