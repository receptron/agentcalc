import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrayConstant, emptyPivotShell, textConstant } from "../../src/engine/pivotEmptyShell.ts";
import { GRAND_TOTAL_LABEL, TOTAL_LABEL } from "../../src/engine/functions/groupByLabels.ts";

const shell = (rows: string[], columns: string[], values: string[]): string[][] => emptyPivotShell({ rows, columns, values });

describe("emptyPivotShell", () => {
  it("draws the row and value fields' names and an empty grand total for a pivot without column fields", () => {
    assert.deepEqual(shell(["Region"], [], ["Sales"]), [
      ["Region", "Sales"],
      [TOTAL_LABEL, ""],
    ]);
    assert.deepEqual(shell(["Region"], [], ["Sales", "Qty"]), [
      ["Region", "Sales", "Qty"],
      [TOTAL_LABEL, "", ""],
    ]);
  });

  it("labels the grand total beside subtotals as the drawn table does", () => {
    assert.deepEqual(shell(["Region", "Product"], [], ["Sales"]), [
      ["Region", "Product", "Sales"],
      [GRAND_TOTAL_LABEL, "", ""],
    ]);
  });

  it("names the column fields above one grand total column per value field", () => {
    assert.deepEqual(shell(["Region"], ["Month"], ["Sales", "Qty"]), [
      ["", "Month", ""],
      ["", TOTAL_LABEL, TOTAL_LABEL],
      ["Region", "Sales", "Qty"],
      [TOTAL_LABEL, "", ""],
    ]);
  });

  it("is as wide as its column fields' names when they outnumber the value fields", () => {
    assert.deepEqual(shell(["Region", "Product"], ["Month", "Year"], ["Sales"]), [
      ["", "", "Month", "Year"],
      ["", "", GRAND_TOTAL_LABEL, ""],
      ["", "", "", ""],
      ["Region", "Product", "Sales", ""],
      [GRAND_TOTAL_LABEL, "", "", ""],
    ]);
  });

  it("draws every row as wide as the first", () => {
    const drawn = shell(["A", "B", "C"], ["D", "E", "F"], ["G", "H"]);
    assert.ok(drawn.every((row) => row.length === drawn[0]?.length));
  });

  it("draws nothing for fields that make no pivot", () => {
    assert.deepEqual(shell([], [], ["Sales"]), []);
    assert.deepEqual(shell(["Region"], ["Month"], []), []);
    assert.deepEqual(shell([], [], []), []);
  });
});

describe("arrayConstant", () => {
  it("writes rows of text as an array constant, quotes doubled", () => {
    assert.equal(
      arrayConstant([
        ["Region", 'Say "hi"'],
        ["", "合計"],
      ]),
      '{"Region","Say ""hi""";"","合計"}',
    );
    assert.equal(textConstant(""), '""');
  });
});
