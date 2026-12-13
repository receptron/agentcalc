import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateWorkbook } from "agentcalc";
import { toJsonCellValue } from "../src/cellValue.ts";

const computed = (formula: string) => calculateWorkbook([{ name: "S", data: [[formula]] }], { skipFormatting: true })[0].data[0][0];

describe("toJsonCellValue", () => {
  it("passes numbers, text and logicals through", () => {
    assert.equal(toJsonCellValue(1.5), 1.5);
    assert.equal(toJsonCellValue("x"), "x");
    assert.equal(toJsonCellValue(false), false);
  });

  it("answers an error as an object, and text that spells an error as text", () => {
    assert.deepEqual(toJsonCellValue(computed("=1/0")), { error: "#DIV/0!" });
    assert.deepEqual(toJsonCellValue(computed("=NA()")), { error: "#N/A" });
    assert.equal(toJsonCellValue("#N/A"), "#N/A");
  });

  it("answers blanks, missing values and non-finite numbers as null", () => {
    assert.equal(toJsonCellValue(null), null);
    assert.equal(toJsonCellValue(undefined), null);
    assert.equal(toJsonCellValue(Number.NaN), null);
    assert.equal(toJsonCellValue(Number.POSITIVE_INFINITY), null);
  });
});
