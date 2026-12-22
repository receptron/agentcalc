// scaledSampleStdev and locationPlusScaledNumber, the normal fit's spread past the largest double (#319). The sum is
// held to exactDyadic.ts's oracle, which shares no code with the engine.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dyadicOf, exactProduct, exactSum, roundedToDouble } from "./exactDyadic.ts";
import { locationPlusScaledNumber } from "../../src/engine/functions/location-scale-math.ts";
import { scaledSampleStdev } from "../../src/engine/functions/scaled-spread-math.ts";
import { timesPowerOfTwo, type ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";
import { sampleStdev } from "../../src/engine/functions/statistical-math.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const LARGEST = Number.MAX_VALUE;
// 1.5E308 lies in [2^1023, 2^1024).
const TOP_EXPONENT = 1023;

const isScaled = (value: unknown): value is ScaledNumber => typeof value === "object" && value !== null && "mantissa" in value;

function scaledOf(values: readonly number[]): ScaledNumber {
  const spread = scaledSampleStdev(values);
  assert.ok(isScaled(spread), `${values.join(",")}: ${JSON.stringify(spread)}`);
  return spread;
}

/** location + mantissa · 2^exponent · factor, exactly, rounded once. */
function oracle(location: number, { mantissa, exponent }: ScaledNumber, factor: number): number {
  const product = exactProduct(mantissa, factor);
  return roundedToDouble(exactSum(dyadicOf(location), { integer: product.integer, power: product.power + exponent }));
}

describe("scaledSampleStdev", () => {
  it("is the plain sample standard deviation at exponent 0 wherever that is finite", () => {
    [
      [0.01, -0.02, 0.015, -0.005, 0.03, -0.01],
      [1e308, 1.7e308],
      [0, 1.5e308],
      [-1e308, 1e308],
      [1e-150, 3e-150],
    ].forEach((values) => assert.deepEqual(scaledSampleStdev(values), { mantissa: sampleStdev([...values]), exponent: 0 }, values.join(",")));
  });

  it("carries a spread past the largest double as the spread of the returns shifted by their top power of two", () => {
    assert.equal(sampleStdev([-1.5e308, 1.5e308]), Number.POSITIVE_INFINITY);
    const { mantissa, exponent } = scaledOf([-1.5e308, 1.5e308]);
    assert.equal(exponent, TOP_EXPONENT);
    assert.equal(mantissa, sampleStdev([-1.5e308 / 2 ** TOP_EXPONENT, 1.5e308 / 2 ** TOP_EXPONENT]));
    const mixed = scaledOf([1.5e308, 1.7e308, -1.6e308]);
    assert.equal(mixed.exponent, TOP_EXPONENT);
    assert.ok(Number.isFinite(mixed.mantissa) && mixed.mantissa > 1, String(mixed.mantissa));
  });

  it("carries a spread whose squares fall among the subnormals as that of the values shifted up (#339)", () => {
    const subnormal = scaledOf([5e-324, 1e-323, 0]);
    assert.deepEqual(subnormal, { mantissa: 0.5, exponent: -1073 });
    const small = scaledOf([1e-200, 2e-200]);
    assert.equal(timesPowerOfTwo(small.mantissa, small.exponent), 7.071067811865475e-201);
  });

  it("keeps the plain answer for a non-finite return, too few values or no spread", () => {
    assert.ok(Number.isNaN(scaledOf([Number.POSITIVE_INFINITY, 1.5e308]).mantissa));
    assert.ok(Number.isNaN(scaledOf([Number.NaN, 1.5e308, -1.5e308]).mantissa));
    assert.equal(scaledOf([Number.NaN, 1.5e308, -1.5e308]).exponent, 0);
    assert.equal(scaledSampleStdev([]), DIV_ZERO_ERROR);
    assert.equal(scaledSampleStdev([1.5e308]), DIV_ZERO_ERROR);
    assert.deepEqual(scaledSampleStdev([LARGEST, LARGEST]), { mantissa: 0, exponent: 0 });
  });
});

describe("locationPlusScaledNumber", () => {
  const spread = scaledOf([-1.5e308, 1.5e308]);

  it("rounds the exact location plus the shifted scale times z once", () => {
    [
      [0, -0.2533471031357997],
      [5e306, -0.5],
      [-1e308, 0.7],
      [1.7e308, -0.8],
      [LARGEST, 1e-17],
      [3, 2.5e-16],
    ].forEach(([location = 0, z = 0]) =>
      assert.equal(locationPlusScaledNumber(location, spread, z), oracle(location, spread, z), `${location} + scale · ${z}`),
    );
  });

  it("is the location itself at z of 0, and ±Infinity past the largest double", () => {
    assert.equal(locationPlusScaledNumber(5e306, spread, 0), 5e306);
    assert.equal(locationPlusScaledNumber(0, spread, -1.96), Number.NEGATIVE_INFINITY);
    assert.equal(locationPlusScaledNumber(LARGEST, spread, 0.1), Number.POSITIVE_INFINITY);
  });

  it("is the plain sum of products at exponent 0, and passes a non-finite input through", () => {
    assert.equal(
      locationPlusScaledNumber(0.003, { mantissa: 0.02, exponent: 0 }, -1.6448536269514729),
      oracle(0.003, { mantissa: 0.02, exponent: 0 }, -1.6448536269514729),
    );
    assert.ok(Number.isNaN(locationPlusScaledNumber(Number.NaN, spread, 0.5)));
    assert.equal(locationPlusScaledNumber(0, spread, Number.NEGATIVE_INFINITY), Number.NEGATIVE_INFINITY);
  });
});
