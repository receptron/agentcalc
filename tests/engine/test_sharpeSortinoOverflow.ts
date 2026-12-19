// SHARPE and SORTINO where the excess returns' plain sum, their spread or their squared shortfalls leave the double
// range though the ratio does not (#327). The pins are mpmath's, from
// tests/tools/generate_sharpe_sortino_overflow_reference.py, over the exact binary inputs.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { scaledDownsideDeviation } from "../../src/engine/functions/downside-deviation-math.ts";
import { sharpeRatio, sortinoRatio } from "../../src/engine/functions/risk-metrics-math.ts";

// The engine's mean, spread and root each round once, so a ratio can sit a couple of units from mpmath's.
const RELATIVE_UNITS = 2;

const answerOf = (formula: string): unknown => valuesOf([formula])[0];

function assertNear(formula: string, expected: number): void {
  const actual = answerOf(formula);
  assert.equal(typeof actual, "number", `${formula}: ${String(actual)}`);
  const gap = Math.abs(Number(actual) - expected) / Math.abs(expected);
  assert.ok(gap <= RELATIVE_UNITS * Number.EPSILON, `${formula}: ${String(actual)} against ${String(expected)}`);
}

describe("SHARPE past the double range of its mean or spread", () => {
  it("answers where the plain sum of the excess returns overflows", () => {
    assertNear("=SHARPE({1E308,1.7E308},0,1)", 2.727411870290969);
    assertNear("=SHARPE({1E308,1.7E308},0,12)", 9.44803186502083);
    assertNear("=SHARPE({1.6E308,1.5E308,1.7E308},1E307,1)", 15.000000000000005);
  });

  it("answers where the spread itself is past the largest double, which made the ratio 0", () => {
    assertNear("=SHARPE({1.79E308,-1E308},0,1)", 0.20022019969081453);
    assertNear("=SHARPE({-1.7E308,1.7E308,1.7E308},0,252)", 4.58257569495584);
  });

  it("keeps its errors: no spread, one return, a non-finite one and periods at or below 0", () => {
    assert.equal(answerOf("=SHARPE({1.7E308,1.7E308},0,1)"), "#DIV/0!");
    assert.equal(answerOf("=SHARPE({1E308},0,1)"), "#DIV/0!");
    assert.equal(answerOf("=SHARPE({1E308,1.7E308},0,0)"), "#NUM!");
    assert.equal(String(sharpeRatio([], 0, 1)), "#DIV/0!");
    assert.equal(String(sharpeRatio([1e308, Number.NaN], 0, 1)), "#NUM!");
    assert.equal(String(sharpeRatio([Number.POSITIVE_INFINITY, 1], 0, 1)), "#NUM!");
  });
});

describe("SORTINO past the double range of its mean or squared shortfalls", () => {
  it("answers where the sum or the squares overflow", () => {
    assertNear("=SORTINO({-1E308,-1.7E308,1},0,1)", -0.7903661577010206);
    assertNear("=SORTINO({1.7E308,1E308,-1},0,1)", 1.5588457268119896e308);
  });

  it("answers where the squares overflow over a finite mean, which made the ratio 0", () => {
    assertNear("=SORTINO({1,-1E200,2},0,1)", -0.5773502691896257);
  });

  it("answers where every square underflows, which was #DIV/0!", () => {
    assertNear("=SORTINO({1,-1E-200,2},0,1)", 1.7320508075688773e200);
    assertNear("=SORTINO({3,-1E-170,-2E-170},0,12)", 2.683281572999748e170);
    assert.equal(sortinoRatio([-5e-324], 0, 1), -1);
  });

  it("answers #NUM! where the ratio itself passes the largest double", () => {
    assert.equal(answerOf("=SORTINO({1,2,-5E-324},0,1)"), "#NUM!");
  });

  it("keeps its errors: no shortfall, empty input, a non-finite return and periods at or below 0", () => {
    assert.equal(answerOf("=SORTINO({1E308,1.7E308},0,1)"), "#DIV/0!");
    assert.equal(answerOf("=SORTINO({0,1},0,1)"), "#DIV/0!");
    assert.equal(answerOf("=SORTINO({-1E308,-1.7E308,1},0,-1)"), "#NUM!");
    assert.equal(String(sortinoRatio([], 0, 1)), "#NUM!");
    assert.equal(String(sortinoRatio([-1, Number.NaN], 0, 1)), "#NUM!");
    assert.equal(String(sortinoRatio([Number.NEGATIVE_INFINITY, -1], 0, 1)), "#NUM!");
    assert.equal(String(sortinoRatio([Number.POSITIVE_INFINITY, -1e-200], 0, 1)), "#NUM!");
  });

  it("is 0 where the mean is, the squares overflowing or not", () => {
    assert.equal(answerOf("=SORTINO({1E308,-1E308},0,1)"), 0);
  });
});

describe("scaledDownsideDeviation", () => {
  const plainRoot = (values: readonly number[]): number => Math.sqrt(values.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / values.length);

  it("is the plain root at exponent 0 wherever that is positive and finite, or a shortfall is NaN", () => {
    [[0.01, -0.02, 0.015, -0.005], [1, 2], [-1e150, 1], [-1e-150, 1], [Number.NaN, -1e200], []].forEach((values) =>
      assert.deepEqual(scaledDownsideDeviation(values), { mantissa: plainRoot(values), exponent: 0 }, values.join(",")),
    );
  });

  it("carries the shortfalls' power of two apart where their squares leave the range", () => {
    assert.deepEqual(scaledDownsideDeviation([-1.5e308, 1]), { mantissa: plainRoot([-1.5e308 / 2 ** 1023, 1]), exponent: 1023 });
    assert.deepEqual(scaledDownsideDeviation([-5e-324, 1]), { mantissa: plainRoot([-1, 1]), exponent: -1074 });
    assert.deepEqual(scaledDownsideDeviation([1, 2]), { mantissa: 0, exponent: 0 });
    assert.deepEqual(scaledDownsideDeviation([Number.NEGATIVE_INFINITY, 1]), { mantissa: Number.POSITIVE_INFINITY, exponent: 0 });
  });
});
