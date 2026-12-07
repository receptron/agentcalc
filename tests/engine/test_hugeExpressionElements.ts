// An expression over a full-height column (`SUMPRODUCT(--(A1:A1048576="x"),B1:B1048576)`) answers at
// once: every element whose cells are blank past the sheet's data answers alike, so one is evaluated for
// all of them. Before, each of the million elements was evaluated as a formula of its own. A function of
// the reference (ROW) still tells each element apart.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AT_ONCE = { timeout: 10_000 };
const LAST_ROW = 1_048_576;
const A_COLUMN: (string | number | boolean | null)[] = ["x", 1, "x", -2, "", 3, null, true];
const B_COLUMN = [10, 20, 30, 40, 50, 60, 70, 80];
/** Cells of column A holding something, of the column's LAST_ROW. */
const FILLED_IN_A = 6;

/** The answer of `formula` in D1, beside A1:B8. */
function answerOf(formula: string): CellValue | undefined {
  const data = A_COLUMN.map((cell, row) => [cell, B_COLUMN[row] ?? null, null, row === 0 ? { v: formula } : null]);
  return new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0]?.data[0]?.[3];
}

const column = (letter: string, lastRow = LAST_ROW): string => `${letter}1:${letter}${lastRow}`;

describe("an expression over a full-height column", () => {
  it("SUMPRODUCT of a comparison and a range", AT_ONCE, () => assert.equal(answerOf(`=SUMPRODUCT(--(${column("A")}="x"),${column("B")})`), 40));

  it("SUMPRODUCT of a product of a comparison and a range", AT_ONCE, () => assert.equal(answerOf(`=SUMPRODUCT((${column("A")}>0)*${column("B")})`), 200));

  it("SUMPRODUCT of two expressions", AT_ONCE, () => assert.equal(answerOf(`=SUMPRODUCT((${column("A")}>0)*${column("B")},${column("C")}+1)`), 200));

  it("counts the blank cells, past the data and inside it", AT_ONCE, () =>
    assert.equal(answerOf(`=SUMPRODUCT(--ISBLANK(${column("A")}))`), LAST_ROW - FILLED_IN_A),
  );

  it("a blank cell compared with a number", AT_ONCE, () => assert.equal(answerOf(`=SUMPRODUCT((${column("A")}<1)*1)`), LAST_ROW - FILLED_IN_A + 1));

  it("IF over the column, the blank rows taking the other branch", AT_ONCE, () =>
    assert.equal(answerOf(`=SUMPRODUCT(IF(${column("A")}="x",1,${column("B")}))`), 322),
  );

  it("SUM of N over the column plus one", AT_ONCE, () => assert.equal(answerOf(`=SUM(N(${column("A")})+1)`), LAST_ROW + 3));

  it("ranges of different heights are #VALUE!", AT_ONCE, () =>
    assert.equal(answerOf(`=SUMPRODUCT(--(${column("A")}="x"),${column("B", LAST_ROW - 1)})`), "#VALUE!"),
  );
});

describe("elements that do not answer alike", () => {
  const HEIGHT = 5000;
  const MARKED_ROW = 4999;
  const SHORTER_HEIGHT = 4500;

  it("ROW of a range numbers each element", () => assert.equal(answerOf(`=SUMPRODUCT(--(ROW(${column("A", HEIGHT)})=${MARKED_ROW}))`), 1));

  it("an element past the end of a shorter range is #N/A, not a blank cell", () =>
    assert.equal(answerOf(`=SUMPRODUCT(IFERROR(${column("A", HEIGHT)}+${column("B", SHORTER_HEIGHT)},7))`), 3837));

  it("an element whose cell lies inside the data answers on its own", () => assert.equal(answerOf(`=SUMPRODUCT(--(${column("A", HEIGHT)}=TRUE))`), 1));
});

describe("a range's cells inside the sheet", () => {
  it("are read only as far as the elements read them: an IF branch never taken finds no loop", () => {
    const data = [
      [1, 2, null, { v: '=SUMPRODUCT(IF(A1:A5000="never",B1:B5000,0))' }],
      [3, { v: "=D1" }],
    ];
    const [first] = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }]);
    assert.equal(first?.data[0]?.[3], 0);
    assert.equal(first?.circularLoops, undefined);
  });

  it("a table not yet calculated that would spill past the data is calculated before its cells are read", () => {
    const data = [[null, null, null, { v: "=SUMPRODUCT(B1:B5000*1)" }], [{ v: "=SEQUENCE(4500,2)" }]];
    const [first] = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }]);
    assert.equal(first?.data[0]?.[3], 20_254_500);
  });
});
