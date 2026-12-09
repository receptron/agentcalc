// AREAS (#363): the number of areas in a reference, a union written in brackets counting its pieces.
// The generated check: a union of n generated references, nested at random, counts n.
// Rerun with AREAS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { areaCount } from "../../src/engine/referenceAreas.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [
  [1, 10],
  [2, 20],
  [3, 30],
];

describe("areaCount", () => {
  it("is 1 for a cell or a range, however it is written", () => {
    ["A1", "A1:B3", "$A$1:$B$2", "A:A", "2:3", "Data!A1", "'My Sheet'!A1:B2", "(A1)", "((A1:B2))"].forEach((text) => assert.equal(areaCount(text), 1, text));
  });

  it("counts the pieces of a union, nested ones included", () => {
    assert.equal(areaCount("(A1:A2,B1)"), 2);
    assert.equal(areaCount("(B2:D4,E5,F6:I9)"), 3);
    assert.equal(areaCount("((A1,B1),C1)"), 3);
    assert.equal(areaCount("( A1 , Data!B2 )"), 2);
  });

  it("is null for anything that is no reference or union of references", () => {
    ["1", '"A1"', "A1,B1", "(A1,1)", "(A1,)", "SUM(A1)", "A1+B1", "()", "", "nosuch", "(A1,B1"].forEach((text) => assert.equal(areaCount(text), null, text));
  });
});

describe("AREAS", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(formulaValue("=AREAS(B2:D4)"), 1);
    assert.equal(formulaValue("=AREAS((B2:D4,E5,F6:I9))"), 3);
  });

  it("counts a reference an OFFSET or INDIRECT call names, inside an IF too", () => {
    assert.equal(valueBelow(ROWS, "=AREAS(OFFSET(A1,0,0,2,2))"), 1);
    assert.equal(valueBelow(ROWS, "=IF(TRUE,AREAS(OFFSET(A1,0,0,2,2)),0)"), 1);
    assert.equal(valueBelow(ROWS, '=AREAS(INDIRECT("A1:B2"))'), 1);
    assert.equal(valueBelow(ROWS, '=IF(TRUE,AREAS(INDIRECT("zz")),0)'), "#REF!");
  });

  it("counts a reference a LET name or a LAMBDA parameter passes through, as Excel passes references", () => {
    assert.equal(valueBelow(ROWS, "=LET(x,A1:A2,AREAS(x))"), 1);
    assert.equal(valueBelow(ROWS, "=AREAS(LAMBDA(x,x)(A1:A2))"), 1);
  });

  it("is the argument's error, or #VALUE! for one that is no reference", () => {
    assert.equal(formulaValue("=AREAS(1/0)"), "#DIV/0!");
    ["=AREAS(1)", '=AREAS("A1")', "=AREAS((B2,1))", "=AREAS(SUM(B2))"].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
  });
});

const baseSeed = Number(process.env["AREAS_SEED"] ?? Date.now() % 1_000_000);
const PIECES = ["A1", "B2:C3", "$D$4", "E:E", "3:4", "Data!A1"];

/** A union of `count` references, split into nested brackets at random. */
function generatedUnion(random: () => number, count: number): string {
  if (count === 1) return PIECES[Math.floor(random() * PIECES.length)] ?? "A1";
  const left = 1 + Math.floor(random() * (count - 1));
  return `(${generatedUnion(random, left)},${generatedUnion(random, count - left)})`;
}

describe(`generated unions (seed ${baseSeed})`, () => {
  it("count each reference once", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 100 }).forEach(() => {
      const count = 1 + Math.floor(random() * 6);
      const union = generatedUnion(random, count);
      assert.equal(areaCount(union), count, `seed ${baseSeed}: ${union}`);
    });
  });
});
