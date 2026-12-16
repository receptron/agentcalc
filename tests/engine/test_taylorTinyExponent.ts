/**
 * A power with a tiny exponent r: the recurrence's weight r·j + (j − k) keeps r, where (r + 1)·j − k lost it once
 * r + 1 rounded to 1. Checked against the closed form of (A + B·x)^r, whose factors (r − k + 1)/k each keep their
 * precision. Rerun with TAYLOR_TINY_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { powerSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_TINY_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2_000;
const ORDER = 6;
const RELATIVE_TOLERANCE = 1e-13;
// Below this a coefficient is subnormal and holds fewer digits than a relative bound allows.
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const LEAST_CHECKED_SHARE = 0.25;
const TINY_EXPONENTS = [1e-300, 1e-200, 1e-100, 1e-30, 1e-17, 1.2e-16, 1e-15];

/** The coefficients of (A + B·x)^r: A^r · C(r, k) · (B/A)^k. */
const closedForm = (start: number, slope: number, r: number): number[] =>
  Array.from({ length: ORDER }, (_, k) => k).reduce<number[]>((built, k) => {
    built.push(k === 0 ? start ** r : (built[k - 1] ?? 0) * ((r - (k - 1)) / k) * (slope / start));
    return built;
  }, []);

const assertClose = (actual: number | undefined, expected: number, label: string): void => {
  if (Math.abs(expected) < SMALLEST_NORMAL) return;
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected),
    `${label}: ${String(actual)}, expected ${expected}`,
  );
};

describe("a power with a tiny exponent keeps it in every coefficient", () => {
  it("(1 + x)^1.2E-16 has slope 1.2E-16, and (1 + x + x²)^1.2E-16 a second coefficient r(r+1)/2", () => {
    assert.deepEqual(powerSeries([1, 1], 1.2e-16), [1, 1.2e-16]);
    assertClose(powerSeries([1, 1, 1], 1.2e-16)?.[2], (1.2e-16 * (1.2e-16 + 1)) / 2, "k = 2");
  });

  it("TAYLOR of (1 + x)^r for a tiny r answers r as its slope", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(1+x)^1.2E-16),0,1)", [[""]]).slice(0, 2), [1, 1.2e-16]);
  });

  // Only where every coefficient is a normal number: one below them sends the whole series to the plain route (#240).
  it("keeps an exponent one ulp above 1, whose weight r·1 + (1 − 2) is 2^-52 where (r + 1)·1 − 2 rounded to 0", () => {
    // mpmath at 2000 bits; main answered #NUM!.
    const expected = [1.0000000000000511e100, 1.0000000000000513e167, 1.1102230246252136e218, -3.7007434154173777e284];
    const answers = spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E100+1E167*x+1E210*x^3)^(1+2^(-52))),0,3)", [[0]]);
    expected.forEach((value, k) => assertClose(Number(answers[k]), value, `k = ${k}`));
  });

  it("answers the coefficients of a tiny power of a start near the largest double, where main answered 0", () => {
    // mpmath at 2000 bits.
    const expected = [1.0000000000000071, 1.0000000000000072e-17, 5.0000000000000359e-18];
    const answers = spilledColumnBeside("=TAYLOR(LAMBDA(x,(1E308+1E308*x+1E308*x^2)^1E-17),0,2)", [[0]]);
    expected.forEach((value, k) => assertClose(Number(answers[k]), value, `k = ${k}`));
  });

  it(`matches the closed form of (A + B·x)^r (TAYLOR_TINY_SEED=${SEED})`, () => {
    const checked = { count: 0 };
    forTrials(SEED, TRIALS, (random) => {
      const start = (0.5 + random() * 1.5) * 10 ** Math.floor((random() - 0.5) * 20);
      const slope = (random() - 0.5) * 10 ** Math.floor((random() - 0.5) * 20);
      const r = pick(random, [-1, 1]) * pick(random, TINY_EXPONENTS) * (1 + random());
      const expected = closedForm(start, slope, r);
      if (!expected.every((value) => value === 0 || Math.abs(value) >= SMALLEST_NORMAL)) return;
      checked.count += 1;
      const series = powerSeries([start, slope, 0, 0, 0, 0], r);
      const label = `(${start} + ${slope}·x)^${r} (TAYLOR_TINY_SEED=${SEED})`;
      expected.forEach((value, k) => assertClose(series?.[k], value, `${label} k = ${k}`));
    });
    assert.ok(checked.count >= TRIALS * LEAST_CHECKED_SHARE, `only ${checked.count} of ${TRIALS} trials had normal coefficients`);
  });
});
