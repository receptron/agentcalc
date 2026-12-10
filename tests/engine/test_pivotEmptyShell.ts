import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyPivotShell, shellFormula, textConstant, type ShellCell } from "../../src/engine/pivotEmptyShell.ts";
import { GRAND_TOTAL_LABEL, TOTAL_LABEL } from "../../src/engine/functions/groupByLabels.ts";

const shell = (rows: string[], columns: string[], values: string[]): ShellCell[][] => emptyPivotShell({ rows, columns, values });
const f = (field: string): ShellCell => ({ field });

describe("emptyPivotShell", () => {
  it("names the row and value fields above an empty grand total for a pivot without column fields", () => {
    assert.deepEqual(shell(["Region"], [], ["Sales"]), [
      [f("Region"), f("Sales")],
      [TOTAL_LABEL, ""],
    ]);
    assert.deepEqual(shell(["Region"], [], ["Sales", "Qty"]), [
      [f("Region"), f("Sales"), f("Qty")],
      [TOTAL_LABEL, "", ""],
    ]);
  });

  it("labels the grand total beside subtotals as the drawn table does", () => {
    assert.deepEqual(shell(["Region", "Product"], [], ["Sales"]), [
      [f("Region"), f("Product"), f("Sales")],
      [GRAND_TOTAL_LABEL, "", ""],
    ]);
  });

  it("names the column fields above one grand total column per value field", () => {
    assert.deepEqual(shell(["Region"], ["Month"], ["Sales", "Qty"]), [
      ["", f("Month"), ""],
      ["", TOTAL_LABEL, TOTAL_LABEL],
      [f("Region"), f("Sales"), f("Qty")],
      [TOTAL_LABEL, "", ""],
    ]);
  });

  it("is as wide as its column fields' names when they outnumber the value fields", () => {
    assert.deepEqual(shell(["Region", "Product"], ["Month", "Year"], ["Sales"]), [
      ["", "", f("Month"), f("Year")],
      ["", "", GRAND_TOTAL_LABEL, ""],
      ["", "", "", ""],
      [f("Region"), f("Product"), f("Sales"), ""],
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

describe("shellFormula", () => {
  it("stacks the rows, each field written by the given expression and each label as text, quotes doubled", () => {
    const written = shellFormula(
      [
        [f("Region"), 'Say "hi"'],
        ["", TOTAL_LABEL],
      ],
      (field) => `NAME(${textConstant(field)})`,
    );
    assert.equal(written, 'VSTACK(HSTACK(NAME("Region"),"Say ""hi"""),HSTACK("","合計"))');
    assert.equal(textConstant(""), '""');
  });
});
