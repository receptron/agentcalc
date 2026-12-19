// SHARPE and SORTINO where the excess returns' plain sum, their spread or their squared shortfalls leave the double
// range though the ratio does not (#327). The pins are mpmath's, from
// tests/tools/generate_sharpe_sortino_overflow_reference.py, over the exact binary inputs.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { scaledDownsideDeviation } from "../../src/engine/functions/downside-deviation-math.ts";
import { mayRescue } from "../../src/engine/functions/ratio-rescue-math.ts";
import { sharpeRatio, sortinoRatio } from "../../src/engine/functions/risk-metrics-math.ts";

// The engine rounds its spread, root, √periods and quotient on the way, so a ratio can sit a couple of units from mpmath's.
const RELATIVE_UNITS = 2;

const MANY_SMALL_SQUARES = 10_000;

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

  it("annualises before the power of two is restored, so a tiny ratio times a huge √periods is kept", () => {
    assertNear("=SHARPE({1E308,1E308,-1E308,-1E308,1E-100},0,1E308)", 2e-255);
  });

  it("keeps main's plain answer wherever its mean and spread are doubles", () => {
    // Main compatibility snapshot: the plain sum loses the 1, as on main, though the exact mean is 1/3.
    assert.ok(Object.is(sharpeRatio([1e16, 1, -1e16], 0, 1), 0));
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

  it("carries the mean exactly, so a sum that rounds to 0 or loses its small terms keeps its sign and digits", () => {
    assertNear("=SORTINO({-5E-324,0},0,1)", -0.7071067811865476);
    assertNear("=SORTINO({1E200,1,-1E200,-0.5},0,1)", 2.5e-201);
  });

  it("annualises before the power of two is restored", () => {
    assertNear("=SORTINO({1E308,1E308,-0.1},0,0.01)", 1.1547005383792515e308);
    assertNear("=SORTINO({1E308,1E308,-1E308,-1E308,1E-100},0,1E308)", 3.1622776601683793e-255);
  });

  it("sums the shifted squares compensated, so many small ones beside a large one are kept", () => {
    const shortfalls = [-(2 ** 665), ...Array.from({ length: MANY_SMALL_SQUARES }, () => -(2 ** 638))];
    const ratio = sortinoRatio(shortfalls, 0, 1);
    const expected = -0.010000245058303683;
    assert.ok(Math.abs(Number(ratio) - expected) <= RELATIVE_UNITS * Number.EPSILON * Math.abs(expected), String(ratio));
  });

  it("answers #NUM! where the ratio itself passes the largest double", () => {
    assert.equal(answerOf("=SORTINO({1,2,-5E-324},0,1)"), "#NUM!");
  });

  it("decides finite or #NUM! on its rounded quotient within a fraction of a unit of the largest double", () => {
    // Engine snapshot: mpmath's ratio lies below the largest double by a fraction of a unit and rounds to it.
    assert.equal(answerOf("=SORTINO({8.778810012547002E127,-2.819417967180913E-181,0},0,1)"), "#NUM!");
  });

  it("keeps its errors: no shortfall, empty input, a non-finite return and periods at or below 0", () => {
    assert.equal(answerOf("=SORTINO({1E308,1.7E308},0,1)"), "#DIV/0!");
    assert.equal(answerOf("=SORTINO({0,1},0,1)"), "#DIV/0!");
    assert.equal(answerOf("=SORTINO({-1E308,-1.7E308,1},0,-1)"), "#NUM!");
    assert.equal(String(sortinoRatio([], 0, 1)), "#NUM!");
    assert.equal(String(sortinoRatio([-1, Number.NaN], 0, 1)), "#NUM!");
    assert.equal(String(sortinoRatio([Number.NEGATIVE_INFINITY, -1], 0, 1)), "#NUM!");
    assert.equal(String(sortinoRatio([Number.POSITIVE_INFINITY, -1e-200], 0, 1)), "#DIV/0!");
  });

  it("keeps main's plain answer wherever its mean and downside deviation are doubles", () => {
    // Main compatibility snapshot: the plain sum loses the 1, as on main, though the exact mean is 1/3.
    assert.ok(Object.is(sortinoRatio([1e16, 1, -1e16], 0, 1), 0));
  });

  it("is 0 where the mean is, the squares overflowing or not", () => {
    assert.equal(answerOf("=SORTINO({1E308,-1E308},0,1)"), 0);
  });
});

describe("scaledDownsideDeviation", () => {
  const plainRoot = (values: readonly number[]): number => Math.sqrt(values.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / values.length);

  it("is the plain root at exponent 0 wherever that is positive and finite", () => {
    [[0.01, -0.02, 0.015, -0.005], [1, 2], [-1e150, 1], [-1e-150, 1], []].forEach((values) =>
      assert.deepEqual(scaledDownsideDeviation(values), { mantissa: plainRoot(values), exponent: 0 }, values.join(",")),
    );
  });

  it("carries the shortfalls' power of two apart where their squares leave the range", () => {
    assert.deepEqual(scaledDownsideDeviation([-1.5e308, 1]), { mantissa: plainRoot([-1.5e308 / 2 ** 1023, 1]), exponent: 1023 });
    assert.deepEqual(scaledDownsideDeviation([-5e-324, 1]), { mantissa: plainRoot([-1, 1]), exponent: -1074 });
    assert.deepEqual(scaledDownsideDeviation([1, 2]), { mantissa: 0, exponent: 0 });
  });
});

const SHORTFALL_UNDERFLOWS = [1, -1e-200];
const SPREAD_ONCE_UNDERFLOWED = [1e-200, 2e-200];

describe("mayRescue", () => {
  it("is true only for finite excess returns, a finite level and finite periods above 0", () => {
    assert.equal(mayRescue({ excess: [1e308, -1e-200], level: 0, periodsPerYear: 1 }), true);
    assert.equal(mayRescue({ excess: [], level: -1, periodsPerYear: 5e-324 }), true);
  });

  it("is false where any one operand is not finite, or periods are at or below 0", () => {
    [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((bad) => {
      assert.equal(mayRescue({ excess: [1, bad], level: 0, periodsPerYear: 1 }), false, `excess ${String(bad)}`);
      assert.equal(mayRescue({ excess: [1, -1], level: bad, periodsPerYear: 1 }), false, `level ${String(bad)}`);
      assert.equal(mayRescue({ excess: [1, -1], level: 0, periodsPerYear: bad }), false, `periods ${String(bad)}`);
    });
    [0, -0, -1, -Number.MAX_VALUE].forEach((periods) =>
      assert.equal(mayRescue({ excess: [1, -1], level: 0, periodsPerYear: periods }), false, String(periods)),
    );
  });

  // The rule deliberately rejects some inputs the rescue would answer safely, such as a tiny shortfall with
  // periods NaN or +Infinity: they take main's path, which may answer less well, so that main's checks keep their order.
  it("sends every rejected input down main's path, main's answer kept as a compatibility snapshot", () => {
    [Number.NaN, Number.POSITIVE_INFINITY].forEach((periods) => {
      assert.equal(String(sortinoRatio(SHORTFALL_UNDERFLOWS, 0, periods)), "#DIV/0!", `SORTINO ${String(periods)}`);
      assert.equal(String(sharpeRatio(SHORTFALL_UNDERFLOWS, 0, periods)), "#NUM!", `SHARPE ${String(periods)}`);
      // Contract change (#329): main's spread of these underflowed to 0 for #DIV/0!; it is now a normal number, so the
      // rejected periods answer #NUM!.
      assert.equal(String(sharpeRatio(SPREAD_ONCE_UNDERFLOWED, 0, periods)), "#NUM!", `SHARPE of tiny returns ${String(periods)}`);
    });
    assertNear("=SORTINO({1,-1E-200},0,1)", 7.071067811865475e199);
  });
});
