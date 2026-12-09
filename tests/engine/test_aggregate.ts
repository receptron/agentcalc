// AGGREGATE as Microsoft documents it: nineteen functions, the options leaving out nested
// SUBTOTAL / AGGREGATE cells (0–3) and error values (2, 3, 6, 7).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateArgumentKind, liftsFourthArgument, mayAnswerReference, refusesArgument } from "../../src/engine/aggregateArguments.ts";
import { aggregateFunctionName, aggregateOptions, holdsNestedTotal, takesArrayAndK } from "../../src/engine/aggregateOptions.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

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
    assert.deepEqual(aggregateOptions(0), { skipNested: true, skipErrors: false, skipHidden: false });
    assert.deepEqual(aggregateOptions(3), { skipNested: true, skipErrors: true, skipHidden: true });
    assert.deepEqual(aggregateOptions(4), { skipNested: false, skipErrors: false, skipHidden: false });
    assert.deepEqual(aggregateOptions(6), { skipNested: false, skipErrors: true, skipHidden: false });
    assert.deepEqual(aggregateOptions(7.9), { skipNested: false, skipErrors: true, skipHidden: true });
  });

  it("is null outside 0–7", () => {
    assert.equal(aggregateOptions(8), null);
    assert.equal(aggregateOptions(-1), null);
  });
});

describe("holdsNestedTotal", () => {
  it("tells a formula calling SUBTOTAL or AGGREGATE anywhere, a branch never taken included", () => {
    [
      "=SUBTOTAL(9,A1:A2)",
      "=aggregate(9,6,A1)",
      "=0+SUBTOTAL(9,X2)",
      "=LET(x,SUBTOTAL(9,X4),x)",
      "=IF(1,256,AGGREGATE(9,0,X1))",
      "=SUMPRODUCT(SUBTOTAL(9,OFFSET(X1,0,0,1,1)))",
      "=_xlfn.AGGREGATE(9,4,X1)",
      "= subtotal (9,A1)",
    ].forEach((formula) => assert.equal(holdsNestedTotal(formula), true, formula));
  });

  it("is false for a formula only spelling the name, or calling another function", () => {
    ['=IF(1,64,"SUBTOTAL(9)")', "=SUM(A1)", "=A3*32", "=SUBTOTALS(1)", "=MYAGGREGATE(1)", "='SUBTOTAL(1)'!A1", "=SUBTOTAL", "", "SUBTOTAL"].forEach((formula) =>
      assert.equal(holdsNestedTotal(formula), false, formula),
    );
    assert.equal(holdsNestedTotal(null), false);
  });
});

describe("aggregateArgumentKind", () => {
  it("tells a call or a spill, which may answer a reference, from a value", () => {
    ["XLOOKUP(1,A1:A3,B1:B3)", "OFFSET(A1,0,0,3)", "A1#", "SUM(A1)*2", "A1:A3 A2:A4", " (A1:A3) B2 "].forEach((text) =>
      assert.equal(mayAnswerReference(text), true, text),
    );
    ["1", '"1"', "TRUE", "{1,2}", "A1:A3*1", '"OFFSET(A1)"', "#N/A", "", "(A1,A3)", " A1 ", "A1 + 2", '"a b"'].forEach((text) =>
      assert.equal(mayAnswerReference(text), false, text),
    );
  });

  it("is a reference when read as areas, undecided for a call or an error, a value otherwise", () => {
    assert.equal(aggregateArgumentKind("(A1,A3)", "areas"), "reference");
    assert.equal(aggregateArgumentKind("XLOOKUP(1,A1:A3,B1:B3)", "value"), "undecided");
    assert.equal(aggregateArgumentKind("1/0", "error"), "undecided");
    assert.equal(aggregateArgumentKind("{1,2}", "value"), "value");
    assert.equal(aggregateArgumentKind("A1:A3*1", "value"), "value");
  });

  it("refuses a value in functions 1–13 only", () => {
    assert.equal(refusesArgument(9, "value"), true);
    assert.equal(refusesArgument(13.9, "value"), true);
    assert.equal(refusesArgument(9, "reference"), false);
    assert.equal(refusesArgument(9, "undecided"), false);
    assert.equal(refusesArgument(14, "value"), false);
  });

  it("lifts a value always, an undecided argument as k only, a reference never", () => {
    assert.equal(liftsFourthArgument(9, "value"), true);
    assert.equal(liftsFourthArgument(14, "value"), true);
    assert.equal(liftsFourthArgument(14, "undecided"), true);
    assert.equal(liftsFourthArgument(9, "undecided"), false);
    assert.equal(liftsFourthArgument(14, "reference"), false);
    assert.equal(liftsFourthArgument(9, "reference"), false);
  });
});

// A1:A6 = 10, #DIV/0!, 20, a SUBTOTAL (itself #DIV/0!), "x", -5; each formula in column B.
const answers = (formulas: string[]): CellValue[] => {
  const column: StoredCellValue[] = [10, "=1/0", 20, "=SUBTOTAL(9,A1:A3)", "x", -5];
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

  it("refuses an argument that is no reference in the reference form", () => {
    assert.deepEqual(answers(["=AGGREGATE(9,6,A1:A3*2)", "=AGGREGATE(2,4,1)", '=AGGREGATE(9,4,"1")', "=AGGREGATE(4,4,{1,2})", "=AGGREGATE(9,4,A3,TRUE)"]), [
      "#VALUE!",
      "#VALUE!",
      "#VALUE!",
      "#VALUE!",
      "#VALUE!",
    ]);
  });

  it("takes a reference reached through a call, a union or brackets in the reference form", () => {
    assert.deepEqual(
      answers(["=AGGREGATE(9,4,OFFSET(A1,2,0))", "=AGGREGATE(9,4,IF(TRUE,A3))", "=AGGREGATE(9,4,(A1,A3))", "=AGGREGATE(9,4,(A3))"]),
      [20, 20, 30, 20],
    );
  });

  it("leaves out the blank cells of a reference in the array form", () => {
    assert.deepEqual(answers(["=AGGREGATE(15,6,A1:A9,1)", "=AGGREGATE(18,6,A1:A9,0.5)"]), [-5, 10]);
  });

  it("answers an array in the fourth argument element by element, refusing each one in the reference form", () => {
    assert.deepEqual(answers(["=AGGREGATE(14,6,A1:A6,{1;2})", ""]), [20, 10]);
    assert.deepEqual(answers(["=AGGREGATE(15,6,A1:A6,SEQUENCE(2))", ""]), [-5, 10]);
    assert.deepEqual(answers(["=AGGREGATE(9,4,A1,{1;2})", ""]), ["#VALUE!", "#VALUE!"]);
    assert.deepEqual(answers(["=AGGREGATE(9,4,A1,A3:A4)", ""]), ["#DIV/0!", ""]);
    assert.deepEqual(answers(["=AGGREGATE(20,4,A1,{1;2})", "=AGGREGATE(14,8,A1:A6,{1;2})"]), ["#VALUE!", "#VALUE!"]);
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
