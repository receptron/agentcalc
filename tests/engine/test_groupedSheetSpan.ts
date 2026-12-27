// A reference across sheets in brackets that are no call's own is no reference (#NAME?), unless it, or the brackets
// holding it alone, stand as an intersection operand: then it is passed as a reference to no reader (#VALUE!), as the
// same span written without the brackets is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { withSheetSpansWritten } from "../../src/engine/threeDReferences.ts";
import { cellAt } from "./cellAccess.ts";

const SHEETS = ["Sheet1", "Sheet2"];
const SPAN = "Sheet1:Sheet2!B2";

const rows = (values: readonly (readonly (number | string | null)[])[]) => values.map((row) => row.map((v) => ({ v })));

/** What `formula` answers in Sheet1!E1 of a workbook of two sheets, with `x` naming Sheet1!A1:B2. */
function answer(formula: string): unknown {
  const first = rows([[1, 2, 3, null, formula], [4, 5, 6], [7, 8, 9], [], [null, null, null, null, null, 3]]);
  const sheets = [
    { name: "Sheet1", data: first, names: [{ name: "x", refersTo: "=Sheet1!$A$1:$B$2" }] },
    {
      name: "Sheet2",
      data: rows([
        [1, 2],
        [3, 4],
      ]),
    },
  ];
  return cellAt(new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data ?? [], 0, 4);
}

const OPERANDS = [
  "F5",
  "Sheet2!A1",
  "A1:B2",
  "x",
  "INDEX(A1:B2,1,1)",
  "IFNA(A1,0)",
  "IFERROR(A1,0)",
  "XLOOKUP(1,A1:A3,B1:B3)",
  "OFFSET(A1,0,0)",
  "LET(y,A1,y)",
  "CHOOSE(1,A1)",
  "IF(TRUE,A1)",
  'INDIRECT("A1")',
  "TAKE(A1:B2,1)",
];

describe("a bracketed span standing as an intersection operand", () => {
  it("is written as the #VALUE! of a reference no reader takes, on either side and through nested brackets", () => {
    assert.equal(withSheetSpansWritten(`SUM(F5 (${SPAN}))`, SHEETS), "SUM(F5 (#VALUE!))");
    assert.equal(withSheetSpansWritten(`SUM(F5 ((${SPAN})))`, SHEETS), "SUM(F5 ((#VALUE!)))");
    assert.equal(withSheetSpansWritten(`SUM((${SPAN}) F5)`, SHEETS), "SUM((#VALUE!) F5)");
    assert.equal(withSheetSpansWritten(`SUM((${SPAN} F5))`, SHEETS), "SUM((#VALUE! F5))");
    assert.equal(withSheetSpansWritten(`SUM(OFFSET(A1,0,0) (${SPAN}))`, SHEETS), "SUM(OFFSET(A1,0,0) (#VALUE!))");
    // An invocation's bracket after it is an operand to `intersects`, as after the span written bare.
    assert.equal(withSheetSpansWritten(`SUM((${SPAN})())`, SHEETS), "SUM((#VALUE!)())");
  });

  OPERANDS.forEach((operand) => {
    it(`answers as without the brackets beside ${operand}`, () => {
      const bare = answer(`=SUM(${operand} ${SPAN})`);
      assert.equal(bare, "#VALUE!");
      [`=SUM(${operand} (${SPAN}))`, `=SUM(${operand} ((${SPAN})))`, `=SUM((${SPAN}) ${operand})`, `=SUM((${SPAN} ${operand}))`].forEach((formula) =>
        assert.equal(answer(formula), bare, formula),
      );
    });
  });
});

describe("a bracketed span that is no intersection operand", () => {
  it("stays #NAME?, alone, beside an operator, in a list or a call's own bracket", () => {
    [
      "SUM((Sheet1:Sheet2!B2))",
      "SUM(((Sheet1:Sheet2!B2)))",
      "(Sheet1:Sheet2!B2)",
      "SUM(F5 (Sheet1:Sheet2!B2+0))",
      "SUM(F5+(Sheet1:Sheet2!B2))",
      "SUM((Sheet1:Sheet2!B2),1)",
      "SUM((Sheet1:Sheet2!B2):B3)",
      "SUM(A1 (Sheet1:Sheet2!B2,B2))",
    ].forEach((formula) => assert.equal(answer(`=${formula}`), "#NAME?", formula));
  });

  it("leaves a range end to its chain, an operand beside it or not, as main does", () => {
    ["#N/A", "#REF!", "(1/0)", "B3"].forEach((end) => {
      const formula = `SUM(F5 (${SPAN}):${end})`;
      assert.equal(withSheetSpansWritten(formula, SHEETS), formula.replace(SPAN, "#NAME?"), formula);
      assert.equal(withSheetSpansWritten(`SUM(${end}:(${SPAN}) F5)`, SHEETS), `SUM(${end}:(${SPAN}) F5)`, end);
    });
  });

  it("leaves a quoted span after a range colon to its chain", () => {
    ["#N/A", "B3"].forEach((end) =>
      assert.equal(withSheetSpansWritten(`SUM(${end}:('${SPAN.replace("!", "'!")}) F5)`, SHEETS), `SUM(${end}:(#NAME?) F5)`, end),
    );
  });

  it("stops widening at an invocation's own bracket", () => {
    assert.equal(withSheetSpansWritten(`SUM(LAMBDA(x,x)((${SPAN})) F5)`, SHEETS), "SUM(LAMBDA(x,x)((#NAME?)) F5)");
  });

  it("steps over a long run of spaces inside a group", () => {
    const spaces = " ".repeat(8000);
    assert.equal(withSheetSpansWritten(`SUM(F5 (${spaces}${SPAN}))`, SHEETS), `SUM(F5 (${spaces}#VALUE!))`);
  });

  it("reads a deep grouping in time linear in its depth", () => {
    const depth = 4000;
    const formula = `SUM(F5 ${"(".repeat(depth)}${SPAN}${")".repeat(depth)})`;
    const started = performance.now();
    assert.equal(withSheetSpansWritten(formula, SHEETS), formula.replace(SPAN, "#VALUE!"));
    assert.ok(performance.now() - started < 1000, "deep grouping");
  });

  it("is read by a listed function where it is that function's argument", () => {
    assert.equal(answer(`=SUM(${SPAN})`), 9);
  });
});
