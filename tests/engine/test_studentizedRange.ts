// The studentized range distribution TUKEY.HSD takes its p values and intervals from, and the
// adaptive quadrature under it. Two groups reduce it to Student's t (Q = √2·|T|), whose tail has a
// closed form for one and two degrees of freedom; past two groups it is checked against an mpmath
// evaluation of the same double integral at 30 digits, and the fixture checks it against scipy.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { integrate } from "../../src/engine/functions/quadrature.ts";
import { rangeUpperTail, studentizedRangeUpper, studentizedRangeUpperQuantile } from "../../src/engine/functions/studentized-range-math.ts";
import { normalUpperTail, studentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";

const isClose = (actual: number, expected: number, tolerance: number): boolean => Math.abs(actual - expected) <= tolerance * Math.abs(expected);

describe("adaptive Gauss-Kronrod quadrature", () => {
  it("integrates a polynomial, a sine and the normal density to their exact values", () => {
    assert.ok(
      isClose(
        integrate((x) => x ** 5, [0, 1], 1e-12),
        1 / 6,
        1e-15,
      ),
    );
    assert.ok(isClose(integrate(Math.sin, [0, Math.PI], 1e-12), 2, 1e-14));
    assert.ok(
      isClose(
        integrate((x) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI), [-12, -3, 0, 3, 12], 1e-12),
        1,
        1e-14,
      ),
    );
  });

  it("refines a sharp peak until the pieces agree", () => {
    const width = 1e-3;
    const peak = (x: number): number => Math.exp(-(((x - 0.3) / width) ** 2));
    assert.ok(isClose(integrate(peak, [0, 0.3, 1], 1e-12), width * Math.sqrt(Math.PI), 1e-10));
  });

  it("stops halving where the two rules differ by rounding alone", () => {
    const evaluations = { count: 0 };
    const roundingNoise = (x: number): number => {
      evaluations.count += 1;
      return 1 + 4 * Number.EPSILON * Math.sin(1e9 * x);
    };
    assert.ok(isClose(integrate(roundingNoise, [0, 1], 1e-18), 1, 1e-15));
    // One Kronrod rule over the single piece: the tolerance below rounding asks for nothing more.
    assert.equal(evaluations.count, 15);
  });

  it("stops halving toward a singularity before reaching it, alone or inside another integral", () => {
    assert.ok(
      isClose(
        integrate((x) => 1 / Math.sqrt(x), [0, 1], 1e-12),
        2,
        1e-9,
      ),
    );
    // ∫₀¹ 2√(1 + s) ds
    const nested = integrate((s) => integrate((x) => 1 / Math.sqrt(x), [0, 1 + s], 1e-12), [0, 1], 1e-10);
    assert.ok(isClose(nested, (4 / 3) * (2 * Math.SQRT2 - 1), 1e-9));
  });
});

/** P(T > t) for Student's t with one or two degrees of freedom, in closed form. */
const studentTail = (t: number, df: 1 | 2): number => (df === 1 ? 0.5 - Math.atan(t) / Math.PI : 0.5 - t / (2 * Math.sqrt(2 + t * t)));

describe("the range of two normal values", () => {
  it("exceeds w with probability 2·P(Z > w/√2)", () => {
    [0.1, 1, 2.5, 5, 10, 20].forEach((w) => assert.ok(isClose(rangeUpperTail(w, 2), 2 * normalUpperTail(w / Math.SQRT2), 1e-10), String(w)));
  });

  it("is certain to exceed 0 or less", () => {
    assert.equal(rangeUpperTail(0, 3), 1);
    assert.equal(rangeUpperTail(-1, 3), 1);
    assert.equal(rangeUpperTail(Number.POSITIVE_INFINITY, 3), 0);
  });
});

describe("the studentized range", () => {
  it("of two groups is √2·|T|: its tail is twice Student's t's at q/√2", () => {
    ([1, 2] as const).forEach((df) =>
      [0.5, 2, 6, 30, 200].forEach((q) => assert.ok(isClose(studentizedRangeUpper(q, 2, df), 2 * studentTail(q / Math.SQRT2, df), 1e-9), `${q} ${df}`)),
    );
  });

  it("keeps the whole tail of a large q over few degrees of freedom, where its mass lies within a few 1/q of 0", () => {
    // Student's upper tails at 1 and 2 degrees of freedom, written without the cancellation of 0.5 − F(t).
    // At 2 degrees of freedom the tail is about 1/T², so past T near 1e154 it is no longer a normal number.
    const FAR_CASES: readonly [number, 1 | 2][] = [1e3, 1e4, 1e6, 1e160, 1e300, 1e307]
      .map((t): [number, 1 | 2] => [t, 1])
      .concat([1e3, 1e4, 1e6, 1e100].map((t): [number, 1 | 2] => [t, 2]));
    const farTail = (t: number, df: 1 | 2): number =>
      df === 1 ? Math.atan(1 / t) / Math.PI : 1 / (Math.hypot(Math.SQRT2, t) * (Math.hypot(Math.SQRT2, t) + t));
    FAR_CASES.forEach(([t, df]) => assert.ok(isClose(studentizedRangeUpper(Math.SQRT2 * t, 2, df), 2 * farTail(t, df), 1e-12), `${t} ${df}`));
  });

  it("answers an mpmath evaluation of the double integral, where scipy is off in the tenth digit", () => {
    // mpmath at 30 digits (mp.quad over the same integrals): 0.00093715764992800706.
    assert.ok(isClose(studentizedRangeUpper(6, 10, 5000), 0.000937157649928007, 1e-12));
  });

  it("is 1 at q ≤ 0, and falls as q grows", () => {
    assert.equal(studentizedRangeUpper(0, 4, 10), 1);
    const tails = [1, 2, 3, 4, 6, 10].map((q) => studentizedRangeUpper(q, 4, 10));
    assert.ok(tails.every((tail, index) => index === 0 || tail < (tails[index - 1] ?? 1)));
  });

  it("has a quantile whose tail is alpha, √2 times Student's for two groups", () => {
    (
      [
        [0.05, 3, 12],
        [0.01, 5, 30],
        [0.2, 4, 3],
      ] as const
    ).forEach(([alpha, k, df]) =>
      assert.ok(isClose(studentizedRangeUpper(studentizedRangeUpperQuantile(alpha, k, df), k, df), alpha, 1e-9), `${alpha} ${k} ${df}`),
    );
    [2, 7, 40].forEach((df) => assert.ok(isClose(studentizedRangeUpperQuantile(0.05, 2, df), Math.SQRT2 * studentUpperQuantile(0.025, df), 1e-11), String(df)));
  });

  it("has a 5% quantile where the search lands on integrands that differ by rounding alone", () => {
    // scipy.stats.studentized_range.isf(0.05, 3, 6)
    assert.ok(isClose(studentizedRangeUpperQuantile(0.05, 3, 6), 4.339195476520314, 1e-12));
    (
      [
        [4, 4],
        [12, 1],
        [6, 1000],
      ] as const
    ).forEach(([k, df]) => assert.ok(isClose(studentizedRangeUpper(studentizedRangeUpperQuantile(0.05, k, df), k, df), 0.05, 1e-9), `${k} ${df}`));
  });
});
