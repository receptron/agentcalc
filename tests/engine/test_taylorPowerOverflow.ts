/**
 * A power of a series whose start is near the largest double: a_j·p_{k−j} and k·a_0 overflow there while the
 * coefficient p_k does not, which once made TAYLOR answer 0 or #NUM!; so does a start whose power leaves the normal
 * numbers. Checked against the closed form of (A + B·x)^r and against mpmath's values (100 digits) for single
 * coefficients. Rerun with TAYLOR_POWER_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { powerSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 5_000;
const ORDER = 6;
const NEAR_LARGEST_DECADE = 300;
const LARGEST_DECADE = Math.log10(Number.MAX_VALUE);
// r is 0.1 to 0.9 in size: A^r near the largest double stays normal, and r stays clear of the integers where the
// recurrence's weight (r + 1)·j − k cancels.
const EXPONENT_LEAST = 0.1;
const EXPONENT_SPAN = 0.8;
// Below this a coefficient is subnormal and holds fewer digits than a relative bound allows.
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const RELATIVE_TOLERANCE = 1e-13;

/** The coefficients of (A + B·x)^r: A^r · C(r, k) · (B/A)^k. */
const closedForm = (start: number, slope: number, r: number): number[] =>
  Array.from({ length: ORDER }, (_, k) => k).reduce<number[]>((built, k) => {
    built.push(k === 0 ? start ** r : (built[k - 1] ?? 0) * ((r - k + 1) / k) * (slope / start));
    return built;
  }, []);

const nearLargest = (random: Random): number => 10 ** (NEAR_LARGEST_DECADE + random() * (LARGEST_DECADE - NEAR_LARGEST_DECADE));

describe(`powers of a series starting near the largest double (seed ${SEED})`, () => {
  it("match the closed form of (A + B·x)^r", () => {
    forTrials(SEED, TRIALS, (random) => {
      const start = nearLargest(random);
      const slope = start * (2 * random() - 1);
      const r = (random() < 0.5 ? -1 : 1) * (EXPONENT_LEAST + random() * EXPONENT_SPAN);
      const series = [start, slope, ...Array.from({ length: ORDER - 2 }, () => 0)];
      const answer = powerSeries(series, r);
      const expected = closedForm(start, slope, r);
      const label = `seed ${SEED}: (${start} + ${slope}x)^${r} = ${JSON.stringify(answer)}`;
      assert.ok(answer !== null, label);
      expected.forEach(
        (value, k) =>
          Math.abs(value) < SMALLEST_NORMAL || assert.ok(Math.abs((answer[k] ?? NaN) - value) <= RELATIVE_TOLERANCE * Math.abs(value), `${label}, k = ${k}`),
      );
    });
  });

  it("answers TAYLOR's coefficients where they once came back 0 or #NUM!", () => {
    const acosh = spilledColumnBeside("=TAYLOR(LAMBDA(x, ACOSH(1E154+1E153*x)), 0, 3)", [[0]]);
    assert.ok(Math.abs(Number(acosh[3]) - 1 / 3000) <= RELATIVE_TOLERANCE / 3000, `${JSON.stringify(acosh)}`);
    const root = spilledColumnBeside("=TAYLOR(LAMBDA(x, SQRT(1E308+1E307*x)), 0, 3)", [[0]]);
    [1e154, 5e152, -1.25e151, 6.25e149].forEach((value, k) =>
      assert.ok(Math.abs(Number(root[k]) - value) <= RELATIVE_TOLERANCE * Math.abs(value), `${JSON.stringify(root)}`),
    );
  });
});

describe("the scaled route of a power's recurrence", () => {
  it("keeps a coefficient that is a normal number where only k·a_0, a product or the weight (r+1)·j leaves the range", () => {
    const cases: [readonly number[], number, number, number][] = [
      [[1e308, 0, 3e-16], 0.5, 2, 1.5e-170],
      [[1e308, 0, 1e-16], 0.5, 2, 5e-171],
      [[1, 0, 1e-308], 1e308, 2, 1],
      [[1e308, 0, 1e308], 1.2e-16, 2, 1.2000000000001021e-16],
      [[1e308, 0, 1e308], 0.9999, 2, 9.314436115620576e307],
    ];
    cases.forEach(([series, r, k, expected]) => {
      const answer = powerSeries(series, r)?.[k];
      assert.ok(
        answer !== undefined && Math.abs(answer - expected) <= RELATIVE_TOLERANCE * Math.abs(expected),
        `(${series.join(", ")})^${r}: p_${k} = ${answer}`,
      );
    });
  });

  it("leaves the plain answer where the scaled route is not sound: a start whose power is not a normal number, or an infinite term", () => {
    assert.deepEqual(powerSeries([1e290, 1.7e308], -1.12), [0, Number.NaN]);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(0.75+x)^2500),0,2)", [[0]]), [4.4994401489e-313, 1.49981338296874e-309, 2.4986890960259178e-306]);
    ["ACOSH", "ASINH"].forEach((name) => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x, ${name}(1E154+1E154*x)), 0, 2)`, [[0]]), ["#NUM!"]));
  });

  it("keeps an exact zero and the identity power on the scaled route", () => {
    assert.equal(powerSeries([1e55, 1e60, 0, 0, 0, 0, 0], 5)?.[6], 0);
    assert.deepEqual(powerSeries([1, 1e155, 1.1e155, 0], 1), [1, 1e155, 1.1e155, 0]);
    assert.deepEqual(powerSeries([1e308, 1.1e307, 2e307, 0], 1), [1e308, 1.1e307, 2e307, 0]);
  });

  it("answers as the plain recurrence does where it cannot bound a coefficient's error", () => {
    // Cancellation, an uncertain zero and a weight rounded to 0 each leave a coefficient the scaled route cannot vouch
    // for; the plain recurrence's answer stands, #NUM! here.
    [
      "=TAYLOR(LAMBDA(x,(1+1E154*x+1E-150*x^2)^2),0,5)",
      "=TAYLOR(LAMBDA(x,(1+1E154*x+x^2)^2),0,4)",
      "=TAYLOR(LAMBDA(x,SQRT(2^501*(1+5*2^258*x+25*2^514*x^2+x^3))),0,3)",
      "=TAYLOR(LAMBDA(x,SQRT(2^500+2^630*(1+2^(-30))*x+2^758*(1+2^(-29))*x^2+2^780*x^3)),0,3)",
      "=TAYLOR(LAMBDA(x,(1E100+1E167*x+1E210*x^3)^(1+2^(-52))),0,3)",
      // A plain product underflowing before the overflow, and plain coefficients the retry would expose.
      "=TAYLOR(LAMBDA(x,(1E-150+1E-150*x+1E308*x^2+1E308*x^3)^2),0,3)",
      "=TAYLOR(LAMBDA(x,(1+1E20*x+1E-20*x^2+2E307*x^5)^2),0,5)",
      "=TAYLOR(LAMBDA(x,(3+0.1*x+1E150*x^2+x^3+1E308*x^4)^1),0,4)",
      // 4·a_2·p_0 is subnormal, so p_2 keeps few digits though every coefficient is a normal number.
      "=TAYLOR(LAMBDA(x,(1E-150+1.2345E-20*x^2+1E308*x^3)^2),0,3)",
      // A first product or a quotient rounded into the subnormal range or to 0.
      "=TAYLOR(LAMBDA(x,(1E200+5E-324*x+1E150*x^2)^1.5),0,2)",
      "=TAYLOR(LAMBDA(x,(1E100+1E-249*x+1E308*x^2)^0.25),0,3)",
      "=TAYLOR(LAMBDA(x,(1E100+1E-248*x+1E308*x^2)^0.25),0,3)",
    ].forEach((formula) => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"], formula));
    // A scaled coefficient below the normal numbers would be rounded twice (#167): main's answer stands.
    assert.deepEqual(powerSeries([2 ** 1023, 0, 1.4052341443621771e-169], 0.5), [9.480751908109177e153, 0, 0]);
    // A nonzero scaled coefficient that rounds to 0, and one past the largest number, are not answers either.
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,1E150*SQRT(1E308+1E-200*x^2+1E307*x^3)),0,3)", [[0]]), ["#NUM!"]);
    assert.deepEqual(powerSeries([1, 1e155, 0, 1], 2), [1, 2e155, Infinity, Number.NaN]);
    // A tiny exponent's plain weight cancels (#170): its plain answer stands, not a scaled one built on it.
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E308+1E308*x+1E308*x^2)^1E-17),0,2)", [[0]]), [1.000000000000007, 0, 0]);
    // (1000 + 1E102·x + 1E-100·x²)³: the x⁴ coefficient 3·a_1²·a_2 + 3·a_0·a_2² is answered.
    const cube = powerSeries([1000, 1e102, 1e-100, 0, 0], 3);
    assert.ok(cube !== null && Math.abs((cube[4] ?? 0) - 3e104) <= RELATIVE_TOLERANCE * 3e104, JSON.stringify(cube));
  });

  it("keeps a spill whose plain recurrence was finite where the scaled route declines", () => {
    // −0.000666666666666666676 at 100 digits; the reciprocal root's quadratic term cancels.
    ["ACOSH", "ASINH"].forEach((name) => {
      const spill = spilledColumnBeside(`=TAYLOR(LAMBDA(x,${name}(1E154+1E153*x+1E152*x^2)),0,3)`, [[0]]);
      assert.ok(Math.abs(Number(spill[3]) + 1 / 1500) <= RELATIVE_TOLERANCE / 1500, `${name}: ${JSON.stringify(spill)}`);
    });
  });

  it("keeps the plain recurrence's rounding at an ordinary start", () => {
    assert.equal(powerSeries([3, 3], 0.5)?.[1], 0.8660254037844387);
  });
});
