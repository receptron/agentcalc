// FLOOR and CEILING before they round (a zero number, a zero significance, a positive number over a negative
// significance, an overflowing quotient) and GCD/LCM of a negative fraction. Expected answers are Excel's, as
// IronCalc's test workbooks saved them (tests/engine/fixtures/significance-edges-excel.json). The generated part
// checks every edge against the rule written out independently, and the rounding path against the quotient.
// Rerun with SIGNIFICANCE_EDGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { significanceEdge } from "../../src/engine/significanceEdge.ts";
import { ceilingToSignificance, floorToSignificance } from "../../src/engine/math-ops.ts";
import { greatestCommonDivisor, leastCommonMultiple } from "../../src/engine/functions/integer-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("FLOOR and CEILING edges", () => {
  it("answer 0 for a zero number, whatever the significance", () => {
    [0, -0, 1, -1, 1e-307, 1e308].forEach((significance) => {
      assert.equal(floorToSignificance(0, significance), 0, `FLOOR(0,${significance})`);
      assert.equal(ceilingToSignificance(0, significance), 0, `CEILING(0,${significance})`);
    });
  });

  it("keep FLOOR's #DIV/0! and CEILING's 0 for a zero significance under any other number", () => {
    [10, -10, 1e-307, 9999999999999].forEach((value) => {
      assert.equal(floorToSignificance(value, 0), DIV_ZERO_ERROR, `FLOOR(${value},0)`);
      assert.equal(ceilingToSignificance(value, 0), 0, `CEILING(${value},0)`);
    });
  });

  it("answer #NUM! for a quotient past the largest number, and round one just inside it", () => {
    assert.equal(ceilingToSignificance(9999999999999, 1e-307), NUM_ERROR);
    assert.equal(floorToSignificance(-9999999999999, 1e-307), NUM_ERROR);
    assert.equal(ceilingToSignificance(-1e300, -1e-300), NUM_ERROR);
    assert.equal(ceilingToSignificance(10, 1e-307), 10);
    assert.equal(floorToSignificance(1e300, 1e-8), 1e300);
  });

  it("keep #NUM! for a positive number over a negative significance, and round the rest", () => {
    assert.equal(significanceEdge(5, -1, 0), NUM_ERROR);
    assert.equal(significanceEdge(-5, 1, 0), undefined);
    assert.equal(significanceEdge(-5, -1, 0), undefined);
    assert.equal(floorToSignificance(-2.5, 2), -4);
    assert.equal(ceilingToSignificance(-2.5, 2), -2);
  });

  it("read through the functions, blanks, logicals and text included", () => {
    assert.equal(formulaValue("=FLOOR(0,0)"), 0);
    assert.equal(formulaValue('=FLOOR(0,"0")'), 0);
    assert.equal(formulaValue("=FLOOR(0,FALSE)"), 0);
    assert.equal(formulaValue('=FLOOR(0,"")'), "#VALUE!");
    assert.equal(formulaValue("=FLOOR(1,0)"), "#DIV/0!");
    assert.equal(formulaValue("=CEILING(9999999999999,1E-307)"), "#NUM!");
  });
});

describe("GCD and LCM of a negative argument", () => {
  it("answer #NUM! for any negative, a fraction above -1 included", () => {
    [[-0.00037, 0.0001], [-0.5], [-1, 4], [6, -0.999]].forEach((values) => {
      assert.equal(greatestCommonDivisor(values), NUM_ERROR, `GCD(${values})`);
      assert.equal(leastCommonMultiple(values), NUM_ERROR, `LCM(${values})`);
    });
  });

  it("keep truncating the rest, a negative zero and a positive fraction included", () => {
    assert.equal(greatestCommonDivisor([-0, 0.5, 6.9, 4]), 2);
    assert.equal(leastCommonMultiple([0.0001, 4]), 0);
    assert.equal(leastCommonMultiple([4.5, 6]), 12);
  });
});

describe("recorded Excel answers", () => {
  recordedCases("significance-edges-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });
});

const SEED = Number(process.env["SIGNIFICANCE_EDGE_SEED"] ?? 1001);
const CASES = 400;
const MAGNITUDES = [0, 1e-308, 1e-307, 1e-12, 0.1, 1, 2.5, 7.9, 10, 9999999999999, 1e300, 1e308];
const SIGNS = [1, -1];

/** The edge answer written out as the issue states it, for a zero-significance answer `byZero`. */
function expectedEdge(value: number, significance: number, byZero: unknown): unknown {
  if (value === 0) return 0;
  if (significance === 0) return byZero;
  if (value > 0 && significance < 0) return NUM_ERROR;
  return Math.abs(value / significance) === Infinity ? NUM_ERROR : undefined;
}

describe(`generated FLOOR/CEILING edges (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const signed = (): number => pick(random, MAGNITUDES) * pick(random, SIGNS);
  Array.from({ length: CASES }, () => ({ value: signed(), significance: signed() })).forEach(({ value, significance }) => {
    it(`${value} by ${significance}`, () => {
      const floorEdge = expectedEdge(value, significance, DIV_ZERO_ERROR);
      const ceilingEdge = expectedEdge(value, significance, 0);
      assert.equal(significanceEdge(value, significance, DIV_ZERO_ERROR), floorEdge);
      if (floorEdge !== undefined) assert.equal(floorToSignificance(value, significance), floorEdge);
      if (ceilingEdge !== undefined) assert.equal(ceilingToSignificance(value, significance), ceilingEdge);
      if (floorEdge === undefined) assert.ok(Number.isFinite(floorToSignificance(value, significance)), "a rounded quotient is a number");
    });
  });
});
