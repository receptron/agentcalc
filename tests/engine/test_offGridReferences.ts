// A reference past column XFD or row 1048576 is a name to Excel, so an undefined one is #NAME?; it had been read
// as cells past the grid, `A1:Sheet2` as millions of them (#655). INDIRECT's text past the grid is #REF!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAreaOnExcelGrid, isOnExcelGrid } from "../../src/engine/excelGrid.ts";
import { expandRange } from "../../src/engine/formulaRefs.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { boundNames, reachesPastGrid, withOffGridReferencesAsNames } from "../../src/engine/offGridReferences.ts";
import { calculateWorkbook } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

const FUNCTIONS = new Set(["SUMXMY2", "ATAN2", "DAYS360"]);
const isFunction = (name: string): boolean => FUNCTIONS.has(name);

/** What each formula answers in Sheet1 (A1 = 1, B1 = 2) of a book with Sheet2 (A1 = 5). */
function answers(formulas: readonly string[]): CellValue[] {
  const [sheet] = calculateWorkbook([
    { name: "Sheet1", data: [[1, 2], ...formulas.map((v) => [{ v }])] },
    { name: "Sheet2", data: [[5]] },
  ]);
  return formulas.map((_, index) => sheet?.data[index + 1]?.[0] ?? null);
}

describe("isOnExcelGrid", () => {
  it("is true for a cell, column or row from A1 to XFD1048576", () => {
    ["A1", "$A$1", "xfd1048576", "XFD", "A", "1", "1048576", "$C$3"].forEach((reference) => assert.equal(isOnExcelGrid(reference), true, reference));
  });

  it("is false past XFD or row 1048576, for row 0, and for text that is no reference", () => {
    ["XFE1", "A1048577", "A0", "0", "XFE", "SHEET2", "ZZZZ2", "", "$", "A1B", "1A", "A-1"].forEach((reference) =>
      assert.equal(isOnExcelGrid(reference), false, reference),
    );
  });
});

describe("isAreaOnExcelGrid", () => {
  it("is true for corners from row 1, column 0 to row 1048576, column 16383, in either order", () => {
    assert.equal(isAreaOnExcelGrid({ startRow: 1, endRow: 1048576, startCol: 0, endCol: 16383 }), true);
    assert.equal(isAreaOnExcelGrid({ startRow: 5, endRow: 2, startCol: 3, endCol: 1 }), true);
  });

  it("is false for any corner past the grid, row 0, a negative column, or a number that is no position", () => {
    [
      { startRow: 1, endRow: 1048577, startCol: 0, endCol: 0 },
      { startRow: 0, endRow: 1, startCol: 0, endCol: 0 },
      { startRow: 1, endRow: 1, startCol: 0, endCol: 16384 },
      { startRow: 1, endRow: 1, startCol: -1, endCol: 0 },
      { startRow: Number.NaN, endRow: 1, startCol: 0, endCol: 0 },
      { startRow: 1, endRow: Infinity, startCol: 0, endCol: 0 },
    ].forEach((corners) => assert.equal(isAreaOnExcelGrid(corners), false, JSON.stringify(corners)));
  });

  it("keeps a range past the grid from being expanded cell by cell", () => {
    assert.deepEqual(expandRange("A1:SHEET2"), []);
    assert.equal(expandRange("A1:B2").length, 4);
  });
});

describe("boundNames", () => {
  const significant = (body: string) => formulaTokens(body).filter((token) => token.text.trim() !== "");

  it("is each name a LET binds and each LAMBDA parameter, uppercased", () => {
    assert.deepEqual([...boundNames(significant("LET(abcd1,1,xfe2,abcd1+1,xfe2)"))], ["ABCD1", "XFE2"]);
    assert.deepEqual([...boundNames(significant("LAMBDA(xfe1, y, xfe1+y)(1,2)"))], ["XFE1", "Y"]);
    assert.deepEqual([...boundNames(significant("SUM(LET(a,{1,2;3,4},a))"))], ["A"]);
  });

  it("is empty without LET or LAMBDA, for a LET value, the last argument, or unbalanced brackets", () => {
    ["SUM(XFE1,2)", "LET(x,XFE1+1,x)", "LET(x)", ")(", "LET((", ""].forEach((body) =>
      assert.deepEqual(
        [...boundNames(significant(body))].filter((name) => name !== "X"),
        [],
        body,
      ),
    );
  });
});

describe("withOffGridReferencesAsNames", () => {
  it("writes a cell, range, whole column or row past the grid as #NAME?, its sheet and other end included", () => {
    const cases: Record<string, string> = {
      XFE1: "#NAME?",
      "$XFE$1+1": "#NAME?+1",
      xfe1: "#NAME?",
      "A1048577*2": "#NAME?*2",
      "SUM(A1:A1048577)": "SUM(#NAME?)",
      "A1:Sheet2": "#NAME?",
      Sheet2: "#NAME?",
      "Sheet2!XFE1": "#NAME?",
      "'My S'!A1:B1048577": "#NAME?",
      "SUM(XFE:XFE)": "SUM(#NAME?)",
      "SUM(1048577:1048577)": "SUM(#NAME?)",
      "SUM(0:1)": "SUM(#NAME?)",
      "XFE1:INDEX(A:A,1)": "#NAME?:INDEX(A:A,1)",
      "IFERROR(XFE1,5)": "IFERROR(#NAME?,5)",
    };
    Object.entries(cases).forEach(([body, written]) => assert.equal(withOffGridReferencesAsNames(body, isFunction), written, body));
  });

  it("leaves references on the grid, names bound in the formula, functions, sheet names and literals", () => {
    [
      "XFD1048576",
      "SUM(A1:XFD1)",
      "SUM(A:XFD)",
      "SUM(1:1048576)",
      "Sheet2!A1",
      "SUM(Sheet1:Sheet3!A1)",
      "LET(abcd1,1,abcd1+1)",
      "LAMBDA(xfe1,xfe1*2)(3)",
      "LOG10(100)+ATAN2(1,1)",
      "MAKEARRAY(2,2,SUMXMY2)",
      '"XFE1"&"A1:Sheet2"',
      "1048577+1",
      "XFE",
      "#REF!",
      "",
    ].forEach((body) => assert.equal(withOffGridReferencesAsNames(body, isFunction), body, body));
  });

  it("reaches past the grid exactly where it rewrites", () => {
    assert.equal(reachesPastGrid("A1:XFE1"), true);
    assert.equal(reachesPastGrid("A1:XFD1"), false);
  });
});

describe("a reference past the grid in a formula", () => {
  it("is #NAME?, an error IFERROR, ISERROR and ERROR.TYPE read", () => {
    assert.deepEqual(answers(["=XFE1", "=A1048577+1", "=IFERROR(XFE1,5)", "=ISERROR(A1:A1048577)", "=ERROR.TYPE(XFE1)", "=ROWS(A1:A1048577)"]), [
      "#NAME?",
      "#NAME?",
      5,
      true,
      5,
      "#NAME?",
    ]);
  });

  it("answers as before on the grid's edge, and where a LET names it", () => {
    assert.deepEqual(
      answers(["=XFD1048576", "=ROWS(A1:A1048576)", "=COLUMNS(A1:XFD1)", "=LET(abcd1,4,abcd1*2)", "=LAMBDA(abcd1,abcd1+1)(2)"]),
      [0, 1048576, 16384, 8, 3],
    );
  });

  it("is #REF! in INDIRECT's text", () => {
    assert.deepEqual(answers(['=INDIRECT("XFE1")', '=INDIRECT("A1048577")', '=INDIRECT("A1:A1048577")', '=ISREF(INDIRECT("XFE1"))', '=INDIRECT("B1")']), [
      "#REF!",
      "#REF!",
      "#REF!",
      false,
      2,
    ]);
  });

  it("answers at once where a call's answer completes a range: an error, or the range on one sheet", { timeout: 10_000 }, () => {
    const [refused, chained] = answers(["=CHOOSE(1,A1,FALSE):OFFSET(Sheet2!$A1,0,0)", "=SUM(Sheet2!$A1:IF(1,Sheet2!A1:A1,B1)%,A1)"]);
    assert.equal(typeof refused, "string");
    // IF answers Sheet2!A1:A1, so the chain is Sheet2!A1: 5% and A1's 1.
    assert.equal(chained, 1.05);
  });

  it("is answered at once, never read cell by cell", { timeout: 10_000 }, () => {
    const [sheet] = calculateWorkbook([
      {
        name: "Sheet2",
        data: [
          [null, null],
          [null, { v: "=A1:Sheet2" }],
        ],
      },
    ]);
    assert.equal(sheet?.data[1]?.[1], "#NAME?");
    assert.deepEqual(answers(["=SUM(A1:Sheet2)", "=A1:ZZZZ2"]), ["#NAME?", "#NAME?"]);
  });
});
