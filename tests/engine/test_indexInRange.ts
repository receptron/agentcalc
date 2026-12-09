// INDEX at an end of a range answers a reference, so `A1:INDEX(A:A,n)` is the range down to row n, as
// in Excel (#380); it answered the cell's value and the range was lost. Elsewhere INDEX is read as
// before. The generated check: SUM(A1:INDEX(A1:A9,n)) is SUM over the first n cells, OFFSET's way.
// Rerun with INDEX_RANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [
  [1, 2],
  [3, 4],
  [5, 6],
];

describe("INDEX beside the range operator", () => {
  it("ends a range at the cell it picks", () => {
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A1:A3,3))"), 9);
    assert.equal(valueBelow(ROWS, "=SUM(INDEX(A1:A3,1):INDEX(A1:A3,2))"), 4);
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A1:B3,2,2))"), 10);
    assert.equal(valueBelow(ROWS, "=AVERAGE(B1:INDEX(B1:B3,MATCH(4,B1:B3,0)))"), 3);
    assert.equal(valueBelow(ROWS, "=ROWS(A1:INDEX(A1:A3,3))"), 3);
  });

  it("grows with the data, the classic COUNTA idiom", () => {
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A:A,3))"), 9);
    assert.deepEqual(spilledBeside("=A1:INDEX(A1:A3,2)", ROWS), [[1], [3]]);
  });

  it("keeps a sheet named once", () => {
    assert.equal(valueBelow(ROWS, "=SUM(S!A1:INDEX(S!A1:A3,2))"), 4);
    assert.equal(valueBelow(ROWS, "=SUM(INDEX(S!A1:A3,1):INDEX(S!A1:A3,3))"), 9);
  });

  it("leaves text that looks like a range alone", () => {
    assert.equal(valueBelow(ROWS, '="S!A1:S!A3"&SUM(A1:INDEX(A1:A3,2))'), "S!A1:S!A34");
  });

  it("answers INDEX's error for a position outside", () => {
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A1:A3,9))"), "#REF!");
    assert.equal(valueBelow(ROWS, '=SUM(A1:INDEX(A1:A3,"x"))'), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=SUM(A1:INDEX(A1:A3,-1))"), "#VALUE!");
  });

  it("takes spaces between the range operator and an INDEX", () => {
    assert.equal(valueBelow(ROWS, "=SUM(INDEX(A1:A3,1) : INDEX(A1:A3,3))"), 9);
  });
});

describe("INDEX elsewhere", () => {
  it("is read as before", () => {
    assert.equal(valueBelow(ROWS, "=INDEX(A1:A3,2)"), 3);
    assert.equal(valueBelow(ROWS, "=SUM(INDEX(A1:A3,2))+1"), 4);
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B3,2,2)*2"), 8);
  });
});

const baseSeed = Number(process.env["INDEX_RANGE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated ends (seed ${baseSeed})`, () => {
  it("A1:INDEX(…,n) sums as OFFSET(A1,0,0,n) does", () => {
    const random = seededRandom(baseSeed);
    const rows = Array.from({ length: 9 }, () => [Math.floor(random() * 20) - 5]);
    Array.from({ length: 9 }, (_, index) => index + 1).forEach((count) => {
      assert.equal(valueBelow(rows, `=SUM(A1:INDEX(A1:A9,${count}))`), valueBelow(rows, `=SUM(OFFSET(A1,0,0,${count}))`), `seed ${baseSeed}: n=${count}`);
    });
  });
});
