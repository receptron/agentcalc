// SHARPE and SORTINO where the excess returns' plain sum, their spread or their squared shortfalls leave the double
// range though the ratio does not (#327). The pins are mpmath's, from
// tests/tools/generate_sharpe_sortino_overflow_reference.py, over the exact binary inputs. Test names describe the
// current engine; "which was" / "which made" name main's answer before #327. SORTINO is one exact rational since #333.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { mayRescue } from "../../src/engine/functions/ratio-rescue-math.ts";
import { sharpeRatio, sortinoRatio } from "../../src/engine/functions/risk-metrics-math.ts";

// SHARPE rounds its spread, root, √periods and quotient on the way; SORTINO rounds once against the engine's mean, which
// a plain sum can round: so a ratio can sit a couple of units from mpmath's.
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

  it("annualises before the answer is rounded", () => {
    assertNear("=SORTINO({1E308,1E308,-0.1},0,0.01)", 1.1547005383792515e308);
    assertNear("=SORTINO({1E308,1E308,-1E308,-1E308,1E-100},0,1E308)", 3.1622776601683793e-255);
  });

  it("keeps many small squares beside a large one", () => {
    const shortfalls = [-(2 ** 665), ...Array.from({ length: MANY_SMALL_SQUARES }, () => -(2 ** 638))];
    const ratio = sortinoRatio(shortfalls, 0, 1);
    const expected = -0.010000245058303683;
    assert.ok(Math.abs(Number(ratio) - expected) <= RELATIVE_UNITS * Number.EPSILON * Math.abs(expected), String(ratio));
  });

  it("answers #NUM! where the ratio itself passes the largest double", () => {
    assert.equal(answerOf("=SORTINO({1,2,-5E-324},0,1)"), "#NUM!");
  });

  it("answers the formula #NUM!, its literals read at 15 digits, and the exact doubles the largest double", () => {
    // Formula snapshot: the sheet reads 8.778810012547E127 and −2.81941796718091E−181, whose ratio overflows.
    assert.equal(answerOf("=SORTINO({8.778810012547002E127,-2.819417967180913E-181,0},0,1)"), "#NUM!");
    // The binary doubles themselves: the exact ratio lies a fraction of a unit below the largest double and rounds to it.
    assert.equal(sortinoRatio([8.778810012547002e127, -2.819417967180913e-181, 0], 0, 1), Number.MAX_VALUE);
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

  it("keeps main's mean wherever it is finite and the plain mean square is finite and nonzero", () => {
    // Main compatibility snapshot: the plain sum loses the 1, as on main, though the exact mean is 1/3.
    assert.ok(Object.is(sortinoRatio([1e16, 1, -1e16], 0, 1), 0));
  });

  it("is 0 where the mean is, the squares overflowing or not", () => {
    assert.equal(answerOf("=SORTINO({1E308,-1E308},0,1)"), 0);
  });
});

const SHORTFALL_UNDERFLOWS = [1, -1e-200];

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
    });
    assertNear("=SORTINO({1,-1E-200},0,1)", 7.071067811865475e199);
  });
});
