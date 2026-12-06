// A database function whose criteria range holds its own cell, with a criteria row naming no database
// field, is on a circular reference: its computed criteria calculate its own formula. It answers as the
// engine answers every loop (#REF!, the loop reported) and at once. Before, each test of a record
// calculated the same function again until the stack ran out, and the calculation never finished.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AT_ONCE = { timeout: 10_000 };
const A_CODE = 65;

type Rows = (string | number | boolean | null)[][];

const sheet = (name: string, rows: Rows) => ({ name, data: rows.map((row) => row.map((v) => (typeof v === "string" && v.startsWith("=") ? { v } : v))) });

const calculated = (...sheets: { name: string; data: unknown[][] }[]) => new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets));

const valueAt = (rows: unknown[][] | undefined, row: number, col: number): CellValue | undefined => {
  const value: unknown = rows?.[row]?.[col];
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? value : undefined;
};

describe("a database function whose computed criteria hold its own formula", () => {
  it("answers #REF! and reports the loop (the smallest workbook found)", AT_ONCE, () => {
    const [first] = calculated(sheet("Sheet1", [[], [null, "=B2*2"], [0], ["=A2>1"], ["=DSUM(A1:A3,1,A1:B7)"]]));
    assert.equal(valueAt(first?.data, 4, 0), "#REF!");
    assert.ok(first?.circularLoops?.some((loop) => loop.some(({ row, col }) => row === 4 && col === 0)));
  });

  ["DVAR", "DPRODUCT", "DCOUNT", "DGET"].forEach((name) => {
    it(`answers #REF! for ${name}`, AT_ONCE, () => {
      const [first] = calculated(sheet("Sheet1", [[], [null, "=B2*2"], [0], ["=A2>1"], [`=${name}(A1:A3,1,A1:B7)`]]));
      assert.equal(valueAt(first?.data, 4, 0), "#REF!");
    });
  });

  it("answers #REF! for two functions holding each other in their computed criteria", AT_ONCE, () => {
    const [first] = calculated(sheet("Sheet1", [["k", "", ""], [1, "=DSUM(A1:A3,1,B1:C2)", "=DCOUNT(A1:A3,1,B1:C2)"], [2]]));
    assert.deepEqual([valueAt(first?.data, 1, 1), valueAt(first?.data, 1, 2)], ["#REF!", "#REF!"]);
  });

  it("answers #REF! for many functions holding each other, at once", AT_ONCE, () => {
    const count = 7;
    const formulas = Array.from({ length: count }, () => `=DSUM(A1:A4,1,B1:${String.fromCodePoint(A_CODE + count)}2)`);
    const [first] = calculated(sheet("Sheet1", [["k", ...formulas.map(() => "")], [1, ...formulas], [2], [3]]));
    assert.deepEqual(
      first?.data[1]?.slice(1),
      formulas.map(() => "#REF!"),
    );
  });

  it("over a database on another sheet: the loop cell is #REF!, a reader on another sheet finishes", AT_ONCE, () => {
    const [first, second] = calculated(
      sheet("Sheet1", [["=DSUM(Sheet2!A1:A3,1,Sheet2!B1:B2)"]]),
      sheet("Sheet2", [["k", ""], [1, "=DSUM(A1:A3,1,B1:B2)"], [2]]),
    );
    assert.equal(valueAt(second?.data, 1, 1), "#REF!");
    // The record whose test reaches the loop again reads it as 0, so only the second record meets the criteria.
    assert.equal(valueAt(first?.data, 0, 0), 2);
  });

  it("a computed criteria calling a database function with computed criteria of its own is no loop", AT_ONCE, () => {
    const [first] = calculated(sheet("Sheet1", [["k", "", "", ""], [1, "=DCOUNT($A$1:$A$4,1,$D$1:$D$2)>0", "", "=A2>1"], [2], [3], ["=DSUM(A1:A4,1,B1:B2)"]]));
    assert.equal(valueAt(first?.data, 4, 0), 6);
  });

  it("the same criteria address on two sheets is two criteria cells", AT_ONCE, () => {
    // The second record's test is the first to reach Sheet2!A2, whose own computed criteria sit at E2 too.
    const [first, second] = calculated(
      sheet("Sheet1", [["k", "=DSUM(A1:A3,1,E1:E2)", "", "", ""], [1, null, null, null, "=Sheet2!A1>0"], [2]]),
      sheet("Sheet2", [
        [0, "k", "", "", ""],
        ["=DSUM(B1:B3,1,E1:E2)", 1, null, null, "=B2>0"],
        [null, 2],
      ]),
    );
    assert.deepEqual([valueAt(first?.data, 0, 1), valueAt(second?.data, 1, 0)], [2, 3]);
  });

  it("answers #REF! when the criteria name the own sheet in another case", AT_ONCE, () => {
    const [first] = calculated(sheet("Sheet1", [[], [null, "=B2*2"], [0], ["=A2>1"], ["=DSUM(sheet1!A1:A3,1,SHEET1!A1:B7)"]]));
    assert.equal(valueAt(first?.data, 4, 0), "#REF!");
  });

  it("sheets whose names differ only in case keep their criteria cells apart", AT_ONCE, () => {
    const [first] = calculated(
      sheet("Data", [["k", "", ""], [1, "=DCOUNT(DATA!A1:A3,1,DATA!B1:B2)>0", "=DSUM(Data!A1:A3,1,Data!B1:B2)"], [2]]),
      sheet("DATA", [["k", ""], [1, "=A2>1"], [2]]),
    );
    assert.equal(valueAt(first?.data, 1, 2), 3);
  });

  it("a computed criteria that only reads cells still tests every record", AT_ONCE, () => {
    const [first] = calculated(sheet("Sheet1", [["k", ""], [1, "=A2>1"], [2], [3], ["=DSUM(A1:A4,1,B1:B2)"]]));
    assert.equal(valueAt(first?.data, 4, 0), 5);
  });
});
