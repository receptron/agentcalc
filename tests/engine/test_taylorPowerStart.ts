/**
 * The bounded start f₀^m and Miller's step of taylor-power-start-math.ts: the start against powers of two worked by
 * hand (2^(−q·m) with a half power of √2), its bound covering the true value and within the route's limit, and the
 * inputs it refuses.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { boundedPowerStart, powerStep } from "../../src/engine/functions/taylor-power-start-math.ts";
import { exact, UNBOUNDED, type Bounded } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import type { ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";

const ROUTE_LIMIT = 2 ** -40;

/** a / b for scaled a and b, as a double near 1. */
const ratio = (a: ScaledNumber, b: ScaledNumber): number => (a.mantissa / b.mantissa) * 2 ** (a.exponent - b.exponent);

/** Whether the bound holds `expected` and is itself within the route's limit of the value. */
function holds(start: Bounded, expected: ScaledNumber): boolean {
  const relativeBound = ratio(start.uncertainty, start.value);
  return Math.abs(ratio(expected, start.value) - 1) <= relativeBound && relativeBound <= ROUTE_LIMIT;
}

describe("boundedPowerStart", () => {
  it("forms a power below the doubles from its mantissa and exponent", () => {
    assert.ok(holds(boundedPowerStart(2 ** -300, 2.5), { mantissa: 1, exponent: -750 }));
    assert.ok(holds(boundedPowerStart(2 ** -301, 2.5), { mantissa: Math.SQRT2, exponent: -753 }));
    assert.ok(holds(boundedPowerStart(2 ** -400, 3), { mantissa: 1, exponent: -1200 }));
    assert.ok(holds(boundedPowerStart(2 ** 600, -2), { mantissa: 1, exponent: -1200 }));
  });

  it("agrees with Math.pow where the power is a normal double", () => {
    [
      [0.3, 2.5],
      [7, 1.5],
      [1e-10, 3.25],
      [3, -0.5],
    ].forEach(([f0 = 0, m = 0]) => assert.ok(holds(boundedPowerStart(f0, m), { mantissa: f0 ** m, exponent: 0 }), `${f0}^${m}`));
  });

  it("is unbounded for a base not above 0, an exponent no finite number, or a power past the bounded route's exponents", () => {
    [
      [0, 2.5],
      [-1, 2.5],
      [Number.NaN, 2],
      [0.5, Number.NaN],
      [0.5, Number.POSITIVE_INFINITY],
      [1e-200, 1e300],
    ].forEach(([f0 = 0, m = 0]) => assert.deepEqual(boundedPowerStart(f0, m), UNBOUNDED, `${f0}^${m}`));
  });
});

describe("powerStep", () => {
  const known = (j: number): Bounded => exact(j + 1);

  it("starts at the bounded start", () => {
    assert.deepEqual(powerStep([2 ** -300, 1], 2.5, 0, known), { products: [[boundedPowerStart(2 ** -300, 2.5)]], divisors: [] });
  });

  it("takes Miller's weights (m + 1)·j − k, exactly for a whole m, over k·f₀", () => {
    const step = powerStep([0.5, 3, 5], 3, 2, known);
    assert.deepEqual(step.divisors, [2, 0.5]);
    assert.deepEqual(step.products, [
      [exact(2), exact(3), exact(2)],
      [exact(6), exact(5), exact(1)],
    ]);
  });

  it("bounds a fractional m's weights by their rounding", () => {
    const [first] = powerStep([0.5, 3], 0.1, 1, known).products;
    const weight = first?.[0];
    assert.ok(weight !== undefined && weight.uncertainty.mantissa > 0, JSON.stringify(weight));
    assert.ok(Math.abs(ratio(weight.value, { mantissa: 0.1, exponent: 0 }) - 1) <= ratio(weight.uncertainty, weight.value), JSON.stringify(weight));
  });
});
