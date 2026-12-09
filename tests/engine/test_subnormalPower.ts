// Excel takes an integer power by a loop of flushing multiplies and PRODUCT by a fold of them, and any
// other negative exponent as the reciprocal of the magnitude power. Checked on the pure rules, on
// formulas, over generated powers against a model loop and the reciprocal, and against Excel's recorded
// answers (tests/engine/fixtures/subnormal-power-excel.json). Rerun with POWER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loopPower, reciprocalPower, takesMultiplyLoop } from "../../src/engine/subnormalPower.ts";
import { power } from "../../src/engine/math-ops.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const LOOP_LIMIT = 2 ** 32 - 1;
const isZero = (value: number | SpreadsheetError): boolean => Object.is(value, 0);

describe("takesMultiplyLoop", () => {
  it("takes an integer exponent of magnitude below 2^32-1", () => {
    [0, 1, -1, 2, -1023, LOOP_LIMIT - 1, -(LOOP_LIMIT - 1)].forEach((exponent) => assert.ok(takesMultiplyLoop(exponent), String(exponent)));
  });

  it("leaves a non-integer exponent, one from 2^32-1 up, NaN and the infinities", () => {
    [0.5, -0.5, 2.0000001, 1 / 3, LOOP_LIMIT, -LOOP_LIMIT, 2 ** 40, Number.NaN, Infinity, -Infinity].forEach((exponent) =>
      assert.equal(takesMultiplyLoop(exponent), false, String(exponent)),
    );
  });
});

describe("loopPower", () => {
  it("flushes a subnormal result and keeps the smallest normal one", () => {
    assert.ok(isZero(loopPower(2 ** -530, 2)));
    assert.ok(isZero(loopPower(0.5, 1023)));
    assert.ok(isZero(loopPower(2, -1023)));
    assert.ok(isZero(loopPower(-(2 ** -354), 3)));
    assert.ok(isZero(loopPower(Math.exp(-720), 1)));
    assert.equal(loopPower(0.5, 1022), SMALLEST_NORMAL);
    assert.equal(loopPower(2, -1022), SMALLEST_NORMAL);
  });

  it("is #DIV/0! where a negative exponent's magnitude power flushes or underflows to 0", () => {
    [
      [1e-160, -2],
      [1e-200, -2],
      [Math.exp(-720), -1],
      [0.5, -1100],
      [-0.5, -1075],
    ].forEach(([base = 0, exponent = 0]) => assert.equal(loopPower(base, exponent), DIV_ZERO_ERROR, `${base}^${exponent}`));
  });

  it("answers Math.pow's value where it is normal", () => {
    assert.equal(loopPower(1 - 2 ** -30, 2 ** 31), Math.pow(1 - 2 ** -30, 2 ** 31));
    assert.equal(loopPower(-3, 5), -243);
    assert.equal(loopPower(10, -2), Math.pow(10, -2));
    assert.equal(loopPower(1e-150, -2), Math.pow(1e-150, -2));
    assert.equal(loopPower(7, 0), 1);
  });

  it("lets an overflow through as an infinity, and a negative exponent's overflow becomes 0", () => {
    assert.equal(loopPower(10, 400), Infinity);
    assert.ok(isZero(loopPower(2, -1100)));
  });
});

describe("reciprocalPower", () => {
  it("is 0 where a negative exponent's magnitude power overflows", () => {
    [
      [2, -1060.5],
      [17, -255.9375],
      [10, -308.5],
      [-2, -LOOP_LIMIT],
      [-2, -(LOOP_LIMIT + 2)],
      [1.5, -Infinity],
      [Infinity, -0.5],
    ].forEach(([base = 0, exponent = 0]) => assert.ok(isZero(reciprocalPower(base, exponent)), `${base}^${exponent}`));
  });

  it("keeps Math.pow's value, a subnormal included, where the magnitude power is finite", () => {
    [
      [2, -1023.5],
      [2, -1022.5],
      [2 ** -530, 2.0000001],
      [8, -1 / 3],
      [10, 400.5],
      [1e-200, -2.5],
      [0.5, -Infinity],
      [Number.NaN, -0.5],
      [2, Number.NaN],
      [Math.exp(-720 / LOOP_LIMIT), LOOP_LIMIT],
    ].forEach(([base = 0, exponent = 0]) => assert.ok(Object.is(reciprocalPower(base, exponent), Math.pow(base, exponent)), `${base}^${exponent}`));
  });
});

describe("power()", () => {
  it("keeps a subnormal for a positive non-integer exponent or one beyond the loop", () => {
    assert.equal(power(2 ** -530, 2.0000001), Math.pow(2 ** -530, 2.0000001));
    assert.equal(power(Math.exp(-720 / LOOP_LIMIT), LOOP_LIMIT), Math.pow(Math.exp(-720 / LOOP_LIMIT), LOOP_LIMIT));
    assert.equal(power(2, -1023.5), Math.pow(2, -1023.5));
  });

  it("is 0 for a negative non-integer exponent whose magnitude power overflows", () => {
    assert.ok(isZero(power(2, -1060.5)));
    assert.ok(isZero(power(17, -255.9375)));
  });

  it("keeps its other rules: odd roots, 0^0, 0 to a negative power, overflow", () => {
    assert.equal(power(-8, 1 / 3), -2);
    assert.equal(power(0, 0), NUM_ERROR);
    assert.equal(power(0, -2), DIV_ZERO_ERROR);
    assert.equal(power(10, 400), NUM_ERROR);
  });
});

describe("a formula", () => {
  it("flushes an integer power through ^, POWER and SERIESSUM", () => {
    assert.ok(Object.is(formulaValue("=(2^-530)^2"), 0));
    assert.ok(Object.is(formulaValue("=POWER(2^-530,2)"), 0));
    assert.ok(Object.is(formulaValue("=SERIESSUM(2^-530,2,0,{1})"), 0));
    assert.equal(formulaValue("=(1E-160)^-2"), "#DIV/0!");
  });

  it("is 0 for a negative fractional exponent whose magnitude power overflows, so dividing by it is #DIV/0!", () => {
    assert.ok(Object.is(formulaValue("=2^-1060.5"), 0));
    assert.ok(Object.is(formulaValue("=POWER(2,-1060.5)"), 0));
    assert.equal(formulaValue("=3/2^-1060.5"), "#DIV/0!");
    assert.equal(formulaValue("=3/POWER(17,-255.9375)"), "#DIV/0!");
    assert.equal(formulaValue("=3/(1E-200)^-2.5"), "#NUM!");
  });

  it("folds PRODUCT with flushing multiplies, keeping a lone subnormal", () => {
    assert.ok(Object.is(formulaValue("=PRODUCT(1E-300,1E-10)"), 0));
    assert.ok(Object.is(formulaValue("=PRODUCT(1E-300,1E-10,1E100)"), 0));
    assert.equal(formulaValue("=PRODUCT(EXP(-720))"), Math.exp(-720));
    assert.equal(formulaValue("=PRODUCT(1E-300,1E-7)"), 1e-300 * 1e-7);
  });
});

/** The loop Excel is modelled on: square-and-multiply, each multiply flushed, a negative exponent inverted. */
function modelLoop(base: number, exponent: number): number | SpreadsheetError {
  const state = { result: 1, square: base, left: Math.abs(exponent) };
  while (state.left > 0) {
    if (state.left % 2 === 1) state.result = flush(state.result * state.square);
    state.left = Math.floor(state.left / 2);
    if (state.left > 0) state.square = flush(state.square * state.square);
  }
  if (exponent >= 0) return state.result;
  return state.result === 0 ? DIV_ZERO_ERROR : flush(1 / state.result);
}
const flush = (value: number): number => (Math.abs(value) < SMALLEST_NORMAL ? 0 : value);

const MAX_MODEL_EXPONENT = 5000;
const BOUNDARY_SLACK = 1e-9;
const randomBase = (random: Random): number => (random() < 0.5 ? -1 : 1) * (random() < 0.3 ? 1 : 1 + random()) * 2 ** Math.floor(random() * 2200 - 1100);
const randomExponent = (random: Random): number => pick(random, [1, -1]) * Math.floor(random() ** 2 * MAX_MODEL_EXPONENT);
const nearBoundary = (base: number, exponent: number): boolean => {
  const magnitude = Math.abs(Math.pow(base, exponent));
  return [SMALLEST_NORMAL, 1 / SMALLEST_NORMAL].some((edge) => Math.abs(magnitude / edge - 1) < BOUNDARY_SLACK);
};

describe("generated integer powers", () => {
  const baseSeed = Number(process.env["POWER_SEED"] ?? Date.now() % 1_000_000);
  const CASES = 20000;

  it(`flush and fail exactly where the model loop does, keeping Math.pow's value (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }, (): [number, number] => [randomBase(random), randomExponent(random)])
      .filter(([base, exponent]) => !nearBoundary(base, exponent))
      .forEach(([base, exponent]) => {
        const answer = loopPower(base, exponent);
        const modelled = modelLoop(base, exponent);
        const label = `${base}^${exponent} (seed ${baseSeed})`;
        if (isSpreadsheetErrorValue(modelled) || modelled === 0 || !Number.isFinite(modelled)) assert.deepEqual(answer, modelled, label);
        else assert.equal(answer, Math.pow(base, exponent), label);
      });
  });
});

const randomFraction = (random: Random): number => pick(random, [1, -1]) * (Math.floor(random() * MAX_MODEL_EXPONENT) + random());

describe("generated non-loop powers", () => {
  const baseSeed = Number(process.env["POWER_SEED"] ?? Date.now() % 1_000_000);
  const CASES = 20000;

  it(`are 0 exactly where the reciprocal of the magnitude power is, else Math.pow's value (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }, (): [number, number] => [Math.abs(randomBase(random)), randomFraction(random)])
      .filter(([, exponent]) => !takesMultiplyLoop(exponent))
      .forEach(([base, exponent]) => {
        const answer = reciprocalPower(base, exponent);
        const label = `${base}^${exponent} (seed ${baseSeed})`;
        if (exponent < 0 && 1 / Math.pow(base, -exponent) === 0) assert.ok(isZero(answer), label);
        else assert.ok(Object.is(answer, Math.pow(base, exponent)), label);
      });
  });
});

describe("integer powers and PRODUCT, against Excel's recorded answers", () => {
  recordedCases("subnormal-power-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
