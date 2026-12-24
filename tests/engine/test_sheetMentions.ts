import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mentionsMissingSheet } from "../../src/engine/sheetMentions.ts";

const SHEETS = ["Sheet1", "My Sheet"];

describe("mentionsMissingSheet", () => {
  it("finds a sheet the workbook lacks anywhere in the text", () => {
    ["XX!A1", "SUM(1,IF(TRUE,XX!A1,0))", "INDEX('No Such'!A1:B2,1)", "[Book2]Sheet1!A1", "SUM(A1,xx!B2:B3)"].forEach((text) =>
      assert.equal(mentionsMissingSheet(text, SHEETS), true, text),
    );
  });

  it("finds none where every sheet named is the workbook's, in text, or where the sheets are unknown", () => {
    ["Sheet1!A1", "SUM('My Sheet'!A1,sheet1!B2)", '"XX!A1"', "A1+1", "", "IF(A1,1,2)"].forEach((text) =>
      assert.equal(mentionsMissingSheet(text, SHEETS), false, text),
    );
    assert.equal(mentionsMissingSheet("XX!A1", undefined), false);
  });
});
