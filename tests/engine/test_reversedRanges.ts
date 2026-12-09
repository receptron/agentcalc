// A range written from its far corner (#318): Excel reads C1:A1 as A1:C1, where every function here
// read no cells (SUM(C1:A1) was 0). The generated check: any two corners give the same cells in
// either order. Rerun with REVERSED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expandRange, parseRangeBounds } from "../../src/engine/formulaRefs.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const ROWS = [
  [1, 2, 3, 99],
  [10, 20, 30, 88],
];

describe("a reversed range", () => {
  it("is read top-left first by every function", () => {
    assert.equal(valueBelow(ROWS, "=SUM(C1:A1)"), 6);
    assert.equal(valueBelow(ROWS, "=SUM(B2:A1)"), 33);
    assert.equal(valueBelow(ROWS, "=SUM(A2:B1)"), 33);
    assert.equal(valueBelow(ROWS, "=MATCH(2,C1:A1)"), 2);
    assert.equal(valueBelow(ROWS, "=HLOOKUP(2,C1:A2,2)"), 20);
    assert.equal(valueBelow(ROWS, "=INDEX(C1:A1,2)"), 2);
    assert.equal(valueBelow(ROWS, "=XLOOKUP(2,C1:A1,C2:A2)"), 20);
    assert.equal(valueBelow(ROWS, "=SUMPRODUCT(C1:A1,C2:A2)"), 140);
    assert.equal(valueBelow(ROWS, "=ROWS(B2:A1)"), 2);
    assert.equal(valueBelow(ROWS, "=COLUMNS(C1:A1)"), 3);
  });

  it("keeps its sheet and absolute marks", () => {
    assert.deepEqual(parseRangeBounds("S!$C$2:A1"), { sheetPrefix: "S!", startCol: 0, startRow: 1, endCol: 2, endRow: 2 });
  });
});

const baseSeed = Number(process.env["REVERSED_SEED"] ?? Date.now() % 1_000_000);

const corner = (random: Random): string => `${indexToColumn(Math.floor(random() * 40))}${1 + Math.floor(random() * 60)}`;

describe(`any two corners (seed ${baseSeed})`, () => {
  it("cover the same cells in either order", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const [first, second] = [corner(random), corner(random)];
      assert.deepEqual(expandRange(`${second}:${first}`), expandRange(`${first}:${second}`), `seed ${baseSeed}: ${first} ${second}`);
    });
  });
});
