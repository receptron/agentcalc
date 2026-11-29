// AGGREGATE as Microsoft documents it: nineteen functions, the options leaving out nested
// SUBTOTAL / AGGREGATE cells (0–3) and error values (2, 3, 6, 7).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateFunctionName, aggregateOptions, isNestedTotalFormula, takesArrayAndK } from "../../src/engine/aggregateOptions.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

describe("aggregateFunctionName and takesArrayAndK", () => {
  it("names the nineteen functions, the number truncated", () => {
    assert.equal(aggregateFunctionName(9), "SUM");
    assert.equal(aggregateFunctionName(7), "STDEV.S");
    assert.equal(aggregateFunctionName(13), "MODE.SNGL");
    assert.equal(aggregateFunctionName(19.9), "QUARTILE.EXC");
    assert.equal(aggregateFunctionName(0), null);
    assert.equal(aggregateFunctionName(20), null);
  });

  it("tells the array form, 14–19, from the reference form", () => {
    assert.equal(takesArrayAndK(13), false);
    assert.equal(takesArrayAndK(14), true);
    assert.equal(takesArrayAndK(19), true);
  });
});

describe("aggregateOptions", () => {
  it("reads what each option leaves out", () => {
    assert.deepEqual(aggregateOptions(0), { skipNested: true, skipErrors: false });
    assert.deepEqual(aggregateOptions(3), { skipNested: true, skipErrors: true });
    assert.deepEqual(aggregateOptions(4), { skipNested: false, skipErrors: false });
    assert.deepEqual(aggregateOptions(6), { skipNested: false, skipErrors: true });
    assert.deepEqual(aggregateOptions(7.9), { skipNested: false, skipErrors: true });
  });

  it("is null outside 0–7", () => {
    assert.equal(aggregateOptions(8), null);
    assert.equal(aggregateOptions(-1), null);
  });

  it("tells a nested SUBTOTAL or AGGREGATE", () => {
    assert.equal(isNestedTotalFormula("=SUBTOTAL(9,A1:A2)"), true);
    assert.equal(isNestedTotalFormula("=aggregate(9,6,A1)"), true);
    assert.equal(isNestedTotalFormula("=SUM(A1)"), false);
    assert.equal(isNestedTotalFormula(null), false);
  });
});

// A1:A6 = 10, #DIV/0!, 20, a SUBTOTAL (itself #DIV/0!), "x", -5; each formula in column B.
const answers = (formulas: string[]): CellValue[] => {
  const column: CellValue[] = [10, "=1/0", 20, "=SUBTOTAL(9,A1:A3)", "x", -5];
  const rows = Math.max(column.length, formulas.length);
  const data = Array.from({ length: rows }, (_, row) => [{ v: column[row] ?? "" }, { v: formulas[row] ?? "" }]);
  return new SpreadsheetEngine()
    .calculate({ name: "S", data })
    .data.slice(0, formulas.length)
    .map((row) => row[1] ?? "");
};

describe("AGGREGATE in a sheet", () => {
  it("leaves out errors, nested totals, both, or nothing, as the options say", () => {
    assert.deepEqual(answers(["=AGGREGATE(9,6,A1:A6)", "=AGGREGATE(9,2,A1:A6)", "=AGGREGATE(9,0,A1:A6)", "=AGGREGATE(9,4,A1:A6)"]), [
      25,
      25,
      "#DIV/0!",
      "#DIV/0!",
    ]);
  });

  it("runs each reference-form function over what is left", () => {
    assert.deepEqual(answers(["=AGGREGATE(1,6,A1:A6)", "=AGGREGATE(2,6,A1:A6)", "=AGGREGATE(4,6,A1:A6)", "=AGGREGATE(12,6,A1:A6)"]), [25 / 3, 3, 20, 10]);
  });

  it("runs the array form over the numbers left, with k", () => {
    assert.deepEqual(
      answers(["=AGGREGATE(14,6,A1:A6,2)", "=AGGREGATE(15,6,A1:A6,1)", "=AGGREGATE(16,6,A1:A6,0.5)", "=AGGREGATE(14,6,A1:A6*2,1)"]),
      [10, -5, 10, 40],
    );
    assert.deepEqual(answers(["=AGGREGATE(14,4,A1:A6,1)"]), ["#DIV/0!"]);
  });

  it("leaves errors out of a calculated array in the reference form too", () => {
    assert.deepEqual(answers(["=AGGREGATE(9,6,A1:A3*2)", "=AGGREGATE(2,6,A1:A3*2)", "=AGGREGATE(9,4,A1:A3*2)"]), [60, 2, "#DIV/0!"]);
  });

  it("takes exactly an array and k in the array form", () => {
    assert.deepEqual(answers(["=AGGREGATE(14,6,A1:A3,1,2)"]), ["#VALUE!"]);
  });

  it("needs k in the array form, and answers its error first", () => {
    assert.deepEqual(answers(["=AGGREGATE(14,6,A1:A3)", "=AGGREGATE(14,6,A2,1/0)", "=AGGREGATE(14,6,A2,1)"]), ["#VALUE!", "#DIV/0!", "#NUM!"]);
  });

  it("is #VALUE! for a bad function number or options, and answers over nothing left", () => {
    assert.deepEqual(answers(["=AGGREGATE(20,6,A1:A6)", "=AGGREGATE(9,8,A1:A6)", "=AGGREGATE(9,6,A2)", "=AGGREGATE(1,6,A2)"]), [
      "#VALUE!",
      "#VALUE!",
      0,
      "#DIV/0!",
    ]);
  });
});
