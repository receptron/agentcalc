// BESSELK against 50-digit values of K_n(x) and of e^x K0, e^x K1 (fixtures/besselk-*reference.json, from
// tests/tools/generate_besselk_reference.py): x drawn around the switch from K's series to its
// integral and across the large-x range, orders K climbs to from K0 and K1.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { besselK } from "../../src/engine/functions/bessel-math.ts";
import { scaledK01ByIntegral } from "../../src/engine/functions/besselKIntegral.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";

// Above the switch, low orders are the integral's sum plus a short climb: a few ulps.
const INTEGRAL_ULPS = 6;
// The series below the switch, and long upward climbs, collect more rounding.
const OTHER_ULPS = 64;
const SERIES_UP_TO = 2;
const LOW_ORDER_UP_TO = 10;

const allowedUlps = (x: number, n: number): number => (x > SERIES_UP_TO && n <= LOW_ORDER_UP_TO ? INTEGRAL_ULPS : OTHER_ULPS);

interface ReferenceCase {
  x: number;
  n: number;
  value: string;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "x") === "number" &&
  typeof Reflect.get(value, "n") === "number" &&
  typeof Reflect.get(value, "value") === "string";

const cases = referenceCases("besselk-reference.json", isReferenceCase);

interface ScaledCase {
  x: number;
  k0: string;
  k1: string;
}

const isScaledCase = (value: unknown): value is ScaledCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "x") === "number" &&
  typeof Reflect.get(value, "k0") === "string" &&
  typeof Reflect.get(value, "k1") === "string";

const scaledCases = referenceCases("besselk-scaled-reference.json", isScaledCase);

const ulpsOff = (actual: unknown, expected: number): number =>
  typeof actual === "number" ? Math.abs(actual - expected) / (Number.EPSILON * Math.abs(expected)) : Number.POSITIVE_INFINITY;

describe("BESSELK against 50-digit references", () => {
  it("covers both sides of the switch from series to integral", () => {
    assert.ok(cases.some(({ x }) => x <= SERIES_UP_TO) && cases.some(({ x }) => x > SERIES_UP_TO && x < SERIES_UP_TO + 1));
  });

  // x sits in a cell: a typed literal keeps only 15 significant digits, as in Excel.
  it("agrees with every reference within its ulps, directly and through =BESSELK(A1,n)", () => {
    cases.forEach(({ x, n, value }) => {
      const expected = Number(value);
      const allowed = allowedUlps(x, n);
      const label = `BESSELK(${x},${n}) vs ${value}`;
      assert.ok(ulpsOff(besselK(x, n), expected) <= allowed, label);
      assert.ok(ulpsOff(valueBelow([[x]], `=BESSELK(A1,${n})`), expected) <= allowed, label);
    });
  });

  it("gives e^x K0 and e^x K1 within a few ulps from x = 2 to the largest double", () => {
    scaledCases.forEach(({ x, k0, k1 }) => {
      const scaled = scaledK01ByIntegral(x);
      assert.ok(ulpsOff(scaled.k0, Number(k0)) <= INTEGRAL_ULPS && ulpsOff(scaled.k1, Number(k1)) <= INTEGRAL_ULPS, `x = ${x}: ${scaled.k0}, ${scaled.k1}`);
    });
  });
});
