import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, normalizeData, calculateSheet } from "../../src/engine/index.js";
import "../../src/engine/functions/index.js";
import { errorPositionsOf } from "../../src/engine/errorPositions.js";
import { DIV_ZERO_ERROR, SpreadsheetError } from "../../src/engine/spreadsheet-errors.js";

describe("errorPositionsOf", () => {
  it("lists error values in reading order and nothing else", () => {
    const na = new SpreadsheetError("#N/A");
    assert.deepEqual(errorPositionsOf([[1, DIV_ZERO_ERROR, "#N/A"], [], [null, "", na]]), [
      { row: 0, col: 1, code: "#DIV/0!" },
      { row: 2, col: 2, code: "#N/A" },
    ]);
    assert.deepEqual(errorPositionsOf([]), []);
  });
});

describe("a formatted calculation's errorPositions", () => {
  const sheet = {
    name: "S",
    data: normalizeData([
      ["#N/A", "=1/0", '="#N/A"', "=NA()", "=A2"],
      ["=B2", "=A2", "=SEQUENCE(2)/0"],
    ]),
  };

  it("names the calculated errors, spilled and circular ones included, and no text spelling one", () => {
    const result = new SpreadsheetEngine().calculate(sheet, [sheet]);
    assert.deepEqual(result.errorPositions, [
      { row: 0, col: 1, code: "#DIV/0!" },
      { row: 0, col: 3, code: "#N/A" },
      { row: 0, col: 4, code: "#REF!" },
      { row: 1, col: 0, code: "#REF!" },
      { row: 1, col: 1, code: "#REF!" },
      { row: 1, col: 2, code: "#DIV/0!" },
      { row: 2, col: 2, code: "#DIV/0!" },
    ]);
    // After formatting, every one of these shows as text.
    assert.equal(result.data[0]?.[1], "#DIV/0!");
  });

  it("is absent where the calculation is not formatted, since the values are still error values there", () => {
    assert.equal(calculateSheet(sheet, [sheet], { skipFormatting: true }).errorPositions, undefined);
  });
});
