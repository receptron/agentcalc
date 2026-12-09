// SERIESSUM (#351), against Microsoft's example.
// The generated check: SERIESSUM equals SUMPRODUCT of the coefficients and the powers, written out.
// Rerun with SERIESSUM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seriesSum } from "../../src/engine/functions/series-sum-math.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const close = (actual: unknown, expected: number, tolerance = 1e-9): void =>
  assert.ok(Math.abs(Number(actual) - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${String(actual)} vs ${expected}`);

describe("SERIESSUM", () => {
  it("answers Microsoft's example", () => {
    close(formulaValue("=SERIESSUM(PI()/4,0,2,{1,-0.5,0.041666667,-0.001388889})"), 0.707103215, 1e-9);
    assert.equal(formulaValue("=SERIESSUM(2,1,1,{1,2,3})"), 34);
  });

  it("reads coefficients from a range, a blank as 0, and one value", () => {
    assert.equal(valueBelow([[1], [""], [3]], "=SERIESSUM(2,0,1,A1:A3)"), 13);
    assert.equal(formulaValue("=SERIESSUM(2,1,1,5)"), 10);
  });

  it("is #VALUE! for a coefficient or argument that is not a number, and passes an error on", () => {
    assert.equal(valueBelow([[1], ["t"], [3]], "=SERIESSUM(2,0,1,A1:A3)"), "#VALUE!");
    assert.equal(valueBelow([[1], [true], [3]], "=SERIESSUM(2,0,1,A1:A3)"), "#VALUE!");
    assert.equal(formulaValue('=SERIESSUM("x",1,1,{1})'), "#VALUE!");
    assert.equal(formulaValue("=SERIESSUM(2,1,1,1/0)"), "#DIV/0!");
    assert.equal(formulaValue('=SERIESSUM(2,0,1,"")'), "#VALUE!");
    assert.equal(formulaValue('=SERIESSUM(2,0,1,{1,""})'), "#VALUE!");
    assert.equal(valueBelow([['=""'], [1]], "=SERIESSUM(2,0,1,A1:A2)"), "#VALUE!");
  });

  it("follows POWER's rules for each power, and is #NUM! past the largest double", () => {
    assert.equal(formulaValue("=SERIESSUM(0,-1,1,{1})"), "#DIV/0!");
    assert.equal(formulaValue("=SERIESSUM(0,0,1,{1,2})"), "#NUM!");
    assert.equal(formulaValue("=SERIESSUM(10,300,10,{1,1})"), "#NUM!");
    assert.equal(seriesSum({ x: 3, firstPower: 0, step: 1, coefficients: [] }), 0);
  });

  it("adds nothing for a power of a negative x that is not whole, taking no odd root (Excel)", () => {
    assert.equal(formulaValue("=SERIESSUM(-8,1/3,1,{1})"), 0);
    assert.equal(formulaValue("=SERIESSUM(-2.2,0,0.5,{1;2})"), 1);
    assert.equal(formulaValue("=SERIESSUM(-2,0,0.5,{1,1,1})"), -1);
  });

  it("is evaluated element by element over x, n and m, never over the coefficients", () => {
    assert.deepEqual(spilledBeside("=SERIESSUM({1,2},1,1,{1,2,3})", [[""]]), [[6, 34]]);
    assert.deepEqual(spilledBeside("=SERIESSUM(2,{0;1},1,{1,1})", [[""]]), [[3], [6]]);
  });
});

const baseSeed = Number(process.env["SERIESSUM_SEED"] ?? Date.now() % 1_000_000);

describe(`SERIESSUM is the sum written out (seed ${baseSeed})`, () => {
  it("for generated series", () => {
    const random = seededRandom(baseSeed);
    const pick = (low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
    Array.from({ length: 100 }).forEach(() => {
      const [x, n, m] = [pick(1, 5) / pick(1, 4), pick(-3, 3), pick(0, 3)];
      const coefficients = Array.from({ length: pick(1, 5) }, () => pick(-9, 9));
      const written = coefficients.map((a, index) => `${a}*${x}^(${n}+${index * m})`).join("+");
      close(formulaValue(`=SERIESSUM(${x},${n},${m},{${coefficients.join(",")}})`), Number(formulaValue(`=${written}`)));
    });
  });
});
