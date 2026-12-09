// A lookup value or a criteria given an array is looked up, or counted, once per element, as Excel
// does (`SUM(COUNTIF(A:A,{"a","b"}))`, `VLOOKUP(A1:A3,T,2,FALSE)`); the table and the criteria range
// are still read whole. These were #VALUE!. The generated check: each element of the call over an
// array is the call on that element. Rerun with LOOKUP_LIFT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const TABLE = [
  ["a", 1, "x"],
  ["b", 2, "y"],
  ["a", 3, "z"],
  ["c", 4, "w"],
];

describe("a lookup value given an array", () => {
  it("is looked up once per element", () => {
    assert.deepEqual(spilledBeside("=VLOOKUP({1;2},B1:C4,2,FALSE)", TABLE), [["x"], ["y"]]);
    assert.deepEqual(spilledBeside('=MATCH({"c","b"},A1:A4,0)', TABLE), [[4, 2]]);
    assert.deepEqual(spilledBeside("=XMATCH({4;1},B1:B4)", TABLE), [[4], [1]]);
    assert.deepEqual(spilledBeside("=XLOOKUP({3;9},B1:B4,C1:C4)", TABLE), [["z"], ["#N/A"]]);
    assert.deepEqual(spilledBeside("=INDEX(C1:C4,{4;1})", TABLE), [["w"], ["x"]]);
  });

  it("and so is a column or row number", () => {
    assert.deepEqual(spilledBeside("=VLOOKUP(2,B1:C4,{1,2},FALSE)", TABLE), [[2, "y"]]);
    assert.deepEqual(spilledBeside("=INDEX(A1:C4,2,{1,3})", TABLE), [["b", "y"]]);
  });

  it("inside a function that reads a table", () => {
    assert.equal(formulaValue("=SUM(VLOOKUP({1,2},{1,10;2,20},2,FALSE))"), 30);
  });
});

describe("a criteria given an array", () => {
  it("counts or adds once per element", () => {
    assert.deepEqual(spilledBeside('=COUNTIF(A1:A4,{"a","b"})', TABLE), [[2, 1]]);
    assert.deepEqual(spilledBeside('=SUMIF(A1:A4,{"a";"c"},B1:B4)', TABLE), [[4], [4]]);
    assert.deepEqual(spilledBeside('=SUMIFS(B1:B4,A1:A4,"a",B1:B4,{">1",">3"})', TABLE), [[3, 0]]);
    assert.deepEqual(spilledBeside('=MAXIFS(B1:B4,A1:A4,{"a","c"})', TABLE), [[3, 4]]);
    assert.deepEqual(spilledBeside("=COUNTIF(A1:A4,A1:A2)", TABLE), [[2], [1]]);
  });

  it("totals as the classic idiom does, in SUM and SUMPRODUCT", () => {
    assert.equal(formulaValue('=SUM(COUNTIF({"a","b","a","c"},{"a","b"}))'), 3);
    assert.deepEqual(spilledBeside('=SUMPRODUCT(COUNTIF(A1:A4,{"a","b"}))', TABLE), [[3]]);
    assert.deepEqual(spilledBeside('=SUMPRODUCT(--(MATCH({"a","b"},A1:A4,0)>0))', TABLE), [[2]]);
  });

  it("leaves one criteria read as before", () => {
    assert.deepEqual(spilledBeside('=COUNTIFS(A1:A4,"a",B1:B4,">1")', TABLE), [[1]]);
  });
});

const baseSeed = Number(process.env["LOOKUP_LIFT_SEED"] ?? Date.now() % 1_000_000);
const CALLS = [
  "VLOOKUP(#,A1:C4,3,FALSE)",
  "MATCH(#,A1:A4,0)",
  "XLOOKUP(#,A1:A4,B1:B4)",
  "COUNTIF(A1:A4,#)",
  "SUMIF(A1:A4,#,B1:B4)",
  'COUNTIFS(A1:A4,#,B1:B4,">1")',
];
const ELEMENTS = ['"a"', '"b"', '"c"', '"z"', '"a*"', '"<>a"', "1", '""'];

describe(`each element is the call on that element (seed ${baseSeed})`, () => {
  it("for generated arrays", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 100 }).forEach(() => {
      const call = pick(random, CALLS);
      const elements = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(random, ELEMENTS));
      const lifted = spilledBeside(`=${call.replace("#", `{${elements.join(";")}}`)}`, TABLE).map((row) => row[0]);
      const single = elements.map((element) => spilledBeside(`=${call.replace("#", element)}`, TABLE)[0]?.[0]);
      assert.deepEqual(lifted, single, `seed ${baseSeed}: ${call} over ${elements.join(",")}`);
    });
  });
});
