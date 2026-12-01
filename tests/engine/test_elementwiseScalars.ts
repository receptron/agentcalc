// Math, date, financial and text functions that take one value in an argument, given an array there,
// answer element by element as Excel does; they were #VALUE! or answered once.
// The generated check: each element of `F(range)` is `F(that cell)`. Rerun with SCALAR_LIFT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

/** Column B of the rows after `formula`, written in B1 beside `rows` in column A, spills: one value a row. */
function spilledColumn(formula: string, rows: CellValue[][]): CellValue[] {
  const data = rows.map((row, index) => [{ v: row[0] ?? "" }, { v: index === 0 ? formula : "" }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return rows.map((_, index) => sheet?.data[index]?.[1] ?? "");
}

const ROWS = [
  ["a-b", 1, "=1/0"],
  ["c-d", 2, "=NA()"],
];

describe("element by element", () => {
  it("math and information", () => {
    assert.deepEqual(spilledBeside("=QUOTIENT(7,B1:B2)", ROWS), [[7], [3]]);
    assert.deepEqual(spilledBeside("=MROUND(B1:B2*3,2)", ROWS), [[4], [6]]);
    assert.deepEqual(spilledBeside("=ERROR.TYPE(C1:C2)", ROWS), [[2], [7]]);
  });

  it("dates, the holidays still a list", () => {
    assert.deepEqual(spilledBeside('=DATEDIF(45000,45400+B1:B2,"d")', ROWS), [[401], [402]]);
    assert.deepEqual(spilledBeside("=DAYS(45010,45000+B1:B2)", ROWS), [[9], [8]]);
    assert.deepEqual(spilledBeside("=NETWORKDAYS(45000,45010+B1:B2)", ROWS), [[8], [9]]);
    assert.equal(formulaValue("=NETWORKDAYS(45000,45010,{45001,45002})"), 6);
  });

  it("financial", () => {
    const payments = spilledBeside("=PMT(0,B1:B2,1000)", ROWS);
    assert.deepEqual(payments, [[-1000], [-500]]);
  });

  it("text, the delimiters still a list", () => {
    assert.deepEqual(spilledBeside('=TEXTBEFORE(A1:A2,"-")', ROWS), [["a"], ["c"]]);
    assert.equal(formulaValue('=TEXTBEFORE("a-b+c",{"+","-"})'), "a");
    assert.equal(valueBelow([["x+y"]], '=TEXTAFTER(A1,{"-","+"})'), "y");
  });
});

const baseSeed = Number(process.env.SCALAR_LIFT_SEED ?? Date.now() % 1_000_000);
const CALLS = [
  "QUOTIENT(#,3)",
  "MROUND(#,2)",
  "N(#)",
  "ERROR.TYPE(#)",
  'DATEDIF(45000,45000+ABS(#),"d")',
  "DAYS(45000,45000+#)",
  "YEARFRAC(45000,45100+#)",
  "WEEKNUM(45000+#)",
  "WORKDAY(45000,#)",
  "NETWORKDAYS(45000,45020+#)",
  "PMT(0.01,12,#)",
  "SLN(1000,#,5)",
  'TEXTBEFORE(#,"b")',
];
const VALUES: CellValue[] = [-3, -1.5, 0, 0.25, 2, 7, "ab", "", "=1/0", "=NA()", true];

describe(`each element is the call on that cell (seed ${baseSeed})`, () => {
  it("for generated columns", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 150 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 3) }, () => [pick(random, VALUES)]);
      const call = pick(random, CALLS);
      const lifted = spilledColumn(`=${call.replaceAll("#", `A1:A${rows.length}`)}`, rows);
      const single = rows.map((_, index) => valueBelow(rows, `=${call.replaceAll("#", `A${index + 1}`)}`));
      assert.deepEqual(lifted, single, `seed ${baseSeed}: ${call} over ${JSON.stringify(rows)}`);
    });
  });
});
