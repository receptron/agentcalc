// Text functions given a range or an array: CONCAT joins every cell, as TEXTJOIN does, and the text
// functions that take one value in each argument answer element by element, as in Excel 365.
// The generated check: CONCAT over a range is TEXTJOIN with no delimiter. Rerun with TEXTARRAYS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const ROWS: StoredCellValue[][] = [
  ["a", 65, 1234.5],
  ["b", 66, -2],
];

describe("CONCAT", () => {
  it("joins every cell of a range or a table, a blank one as nothing", () => {
    assert.equal(valueBelow(ROWS, '=CONCAT(A1:A2,"x")'), "abx");
    assert.equal(valueBelow(ROWS, "=CONCAT(A1:B2)"), "a65b66");
    assert.equal(formulaValue('=CONCAT({"a","b";"c","d"})'), "abcd");
    assert.equal(valueBelow([["a"], [""], ["c"]], "=CONCAT(A1:A3)"), "ac");
  });

  it("is #CALC! past Excel's 32767 characters", () => {
    assert.equal(valueBelow([['=REPT("x",32767)'], ["y"]], "=LEN(CONCAT(A1:A2))"), "#CALC!");
    assert.equal(valueBelow([['=REPT("x",32766)'], ["y"]], "=LEN(CONCAT(A1:A2))"), 32767);
  });

  it("answers the first error among the cells", () => {
    assert.equal(valueBelow([["a"], ["=1/0"]], "=CONCAT(A1:A2)"), "#DIV/0!");
  });

  it("joins values as before", () => {
    assert.equal(formulaValue('=CONCAT(1,TRUE,"x")'), "1TRUEx");
  });
});

describe("element by element", () => {
  it("CONCATENATE, CLEAN, UNICHAR, UNICODE, FIXED, DOLLAR, NUMBERVALUE and T", () => {
    assert.deepEqual(spilledBeside('=CONCATENATE(A1:A2,"x")', ROWS), [["ax"], ["bx"]]);
    assert.deepEqual(spilledBeside('=CONCATENATE("x",{"a","b"})', [[""]]), [["xa", "xb"]]);
    assert.deepEqual(spilledBeside("=CLEAN(A1:A2)", ROWS), [["a"], ["b"]]);
    assert.deepEqual(spilledBeside("=UNICHAR(B1:B2)", ROWS), [["A"], ["B"]]);
    assert.deepEqual(spilledBeside("=UNICODE(A1:A2)", ROWS), [[97], [98]]);
    assert.deepEqual(spilledBeside("=FIXED(C1:C2,1)", ROWS), [["1,234.5"], ["-2.0"]]);
    assert.deepEqual(spilledBeside("=DOLLAR(C1:C2)", ROWS), [["¥1,235"], ["¥-2"]]);
    assert.deepEqual(spilledBeside('=NUMBERVALUE({"1.5","2.5"})', [[""]]), [[1.5, 2.5]]);
    assert.deepEqual(spilledBeside("=T(A1:A2)", ROWS), [["a"], ["b"]]);
  });
});

const baseSeed = Number(process.env["TEXTARRAYS_SEED"] ?? Date.now() % 1_000_000);
const VALUES: StoredCellValue[] = ["a", "B", "", 1, 2.5, true, false, "é"];

describe(`CONCAT over a range (seed ${baseSeed})`, () => {
  it("is TEXTJOIN with no delimiter, blanks kept", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
        Array.from({ length: 2 }, () => VALUES[Math.floor(random() * VALUES.length)] ?? ""),
      );
      const range = `A1:B${rows.length}`;
      assert.equal(valueBelow(rows, `=CONCAT(${range})`), valueBelow(rows, `=TEXTJOIN("",FALSE,${range})`), `seed ${baseSeed}: ${JSON.stringify(rows)}`);
    });
  });
});
