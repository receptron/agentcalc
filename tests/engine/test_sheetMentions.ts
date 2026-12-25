import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { excelFormMentionsMissingSheet, mentionsMissingSheet } from "../../src/engine/sheetMentions.ts";

const SHEETS = ["Sheet1", "My Sheet"];

// Past any recursion depth the runtime allows, so a walk back over spaces must not recurse.
const LONG_SPACE_RUN = 12000;

describe("mentionsMissingSheet", () => {
  it("finds a sheet the workbook lacks anywhere in the text", () => {
    [
      "XX!A1",
      "SUM(1,IF(TRUE,XX!A1,0))",
      "INDEX('No Such'!A1:B2,1)",
      "[Book2]Sheet1!A1",
      "SUM(A1,xx!B2:B3)",
      'SUM(LEN("a\\"b"),XX!A1)',
      "XX:Sheet1!A1",
      "'XX:Sheet1'!A1",
      "SUM(#REF!,1)",
      'SUM(INDIRECT("XX!A1"),1)',
      'indirect ("A"&"1")',
      'MAP("A1",INDIRECT)',
      "SUM(XX!A1:XX!A2)",
      "SUM(Sheet1!A1:XX!A2)",
    ].forEach((text) => assert.equal(mentionsMissingSheet(text, SHEETS), true, text));
  });

  it("finds none where every sheet named is the workbook's, in text, or where the sheets are unknown", () => {
    [
      "Sheet1!A1",
      "SUM('My Sheet'!A1,sheet1!B2)",
      '"XX!A1"',
      "A1+1",
      "",
      "IF(A1,1,2)",
      "SUM(Sheet1!A1:Sheet1!B2)",
      "SUM(Sheet1!A1 : Sheet1!B2)",
      "SUM(#CALC!,#SPILL!,#ERROR!)",
      '"a\\"XX!A1"',
    ].forEach((text) => assert.equal(mentionsMissingSheet(text, SHEETS), false, text));
    assert.equal(mentionsMissingSheet("XX!A1", undefined), false);
    assert.equal(mentionsMissingSheet("#REF!", undefined), true);
    assert.equal(mentionsMissingSheet('"INDIRECT(1)"', SHEETS), false);
  });

  it("reads a formula as a cell holds it, quotes doubled and error literals whole", () => {
    assert.equal(excelFormMentionsMissingSheet('SUM(LEN("a""b"),XX!A1)', SHEETS), true);
    assert.equal(excelFormMentionsMissingSheet('LEN("\\")+LEN("XX!A1")+ISERROR(#CALC!)', SHEETS), false);
  });

  it("reads a long run of spaces before a sheet name without exhausting the stack", () => {
    const spaced = `SUM(${" ".repeat(LONG_SPACE_RUN)}Sheet1!A1)`;
    assert.equal(mentionsMissingSheet(spaced, SHEETS), false);
    assert.equal(excelFormMentionsMissingSheet(spaced, SHEETS), false);
  });
});
