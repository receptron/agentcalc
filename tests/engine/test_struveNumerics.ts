// The numerics under STRUVE: powers and 1/Γ on a separate binary exponent, pair division, and J and Y of a real
// order along a lattice, each against an independent value: the plain double where it is in range, the product
// back, and the Bessel Wronskian. Generated cases print their seed; rerun one with STRUVE_NUMERICS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import {
  scaledPow,
  scaledPowOfPair,
  scaledPowOfScaled,
  scaledReciprocalGamma,
  scaledReciprocalGammaOfPair,
} from "../../src/engine/functions/scaled-power-math.ts";
import { plainValue, type ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";
import { cosPi, gammaAccurate, sinPi } from "../../src/engine/functions/gamma-real-math.ts";
import { ddAdd, ddDivide, ddMultiply, ddOf, ddValue } from "../../src/engine/functions/double-double-math.ts";
import { MAX_ORDER } from "../../src/engine/functions/struve-math.ts";
import { asymptoticSum, besselEnvelope, besselJLattice, besselYReal } from "../../src/engine/functions/bessel-lattice-math.ts";

const SEED = Number(process.env["STRUVE_NUMERICS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const between = (random: Random, low: number, high: number): number => low + random() * (high - low);
const relativeError = (actual: number, expected: number): number => Math.abs(actual - expected) / Math.abs(expected);
/** log2 of a scaled number's size. */
const bits = (scaled: ScaledNumber): number => Math.log2(Math.abs(scaled.mantissa)) + scaled.exponent;

describe(`scaled powers and 1/Γ (seed ${SEED})`, () => {
  const random = seededRandom(SEED);

  it("scaledPow is Math.pow where that is a normal number, and keeps going past the range", () => {
    Array.from({ length: TRIALS }, () => [10 ** between(random, -3, 3), between(random, -100, 100)]).forEach(([base = 1, power = 0]) => {
      const expected = Math.pow(base, power);
      if (Math.abs(Math.log2(expected)) < 1000) assert.ok(relativeError(plainValue(scaledPow(base, power)), expected) < 1e-14, `${base}^${power}`);
    });
    const huge = scaledPow(1e5, 1000);
    assert.ok(Math.abs(bits(huge) - 1000 * Math.log2(1e5)) < 1e-9, "1E5^1000 carries its 16610 bits");
    assert.ok(Math.abs(bits(scaledPow(1e-5, 1000)) + 1000 * Math.log2(1e5)) < 1e-9, "1E-5^1000 likewise below");
    assert.deepEqual(scaledPow(1, 1e6), { mantissa: 1, exponent: 0 });
    assert.deepEqual(scaledPow(Number.MIN_VALUE, -1), { mantissa: 1, exponent: 1074 });
    assert.ok(Math.abs(bits(scaledPow(1e300, -3.5)) + 3.5 * 300 * Math.log2(10)) < 1e-9, "1E300^−3.5");
  });

  it("scaledReciprocalGamma is 1/Γ where Γ is in range, 0 at a pole, and continues by Stirling and reflection", () => {
    Array.from({ length: TRIALS }, () => between(random, -160, 160)).forEach((b) => {
      const expected = 1 / gammaAccurate(b);
      if (expected === 0 || !Number.isFinite(expected)) return;
      assert.ok(relativeError(plainValue(scaledReciprocalGamma(b)), expected) < 1e-13, `${b}`);
    });
    // Γ(1E-310) overflows, but 1/Γ(b) = b/Γ(1 + b) does not.
    assert.ok(relativeError(plainValue(scaledReciprocalGamma(1e-310)), 1e-310) < 1e-13);
    // 1 − b rounds away part of b just above a pole; mpmath: rgamma(-127.99999999999999) = 5.479996650060368939e201.
    assert.ok(relativeError(plainValue(scaledReciprocalGamma(-127.99999999999999)), 5.479996650060369e201) < 1e-15);
    [0, -1, -7, -250].forEach((pole) => assert.equal(scaledReciprocalGamma(pole).mantissa, 0, `${pole}`));
    // ln Γ(1000) = 5905.220423209181…, so 1/Γ(1000) is 2^(−5905.22…/ln 2).
    assert.ok(Math.abs(bits(scaledReciprocalGamma(1000)) + 5905.220423209181 / Math.LN2) < 1e-9);
  });

  it("the pair forms carry the low part by its first-order factor, and equal the plain forms at lo = 0", () => {
    assert.deepEqual(scaledPowOfPair(3, ddOf(2.5)), scaledPow(3, 2.5));
    assert.deepEqual(scaledReciprocalGammaOfPair(ddOf(4.5)), scaledReciprocalGamma(4.5));
    const shifted = plainValue(scaledPowOfPair(10, { hi: 2, lo: 1e-12 }));
    assert.ok(relativeError(shifted, 100 * (1 + 1e-12 * Math.LN10)) < 1e-15);
    // Beside a pole −n, 1/Γ(−n + ε) = (−1)^n·n!·ε·(1 − ε·ψ(n + 1)); the expected values are mpmath's rgamma.
    [
      [0, 1e-17, 1e-17],
      [-1, 1e-17, -1e-17],
      [-4, -3e-16, -7.200000000000003e-15],
      [-170, 2 ** -46, 1.031340789169728e293],
    ].forEach(([hi = 0, lo = 0, expected = 0]) => {
      assert.ok(relativeError(plainValue(scaledReciprocalGammaOfPair({ hi, lo })), expected) < 1e-15, `${hi} + ${lo}`);
    });
  });

  it("STRUVE's pair arguments to 1/Γ, v plus a half-integer, are exact wherever they are negative", () => {
    Array.from({ length: TRIALS }, () => between(random, -MAX_ORDER, MAX_ORDER)).forEach((drawn) => {
      // Half the draws sit a few ulps from a pole −n − ½, where an inexact pair would matter most.
      const v = random() < 0.5 ? drawn : Math.round(drawn) - 0.5 + Math.round(between(random, -4, 4)) * 2 ** -44;
      Array.from({ length: 2 * MAX_ORDER + 4 }, (_, k) => k + 0.5).forEach((addend) => {
        const pair = ddAdd(ddOf(v), ddOf(addend));
        if (pair.hi < 0) assert.equal(pair.lo, 0, `${v} + ${addend}`);
      });
    });
  });

  it("scaledPowOfScaled raises a base held on its own exponent, the plain power where that is in range", () => {
    Array.from({ length: TRIALS }, () => [10 ** between(random, -3, 3), between(random, -40, 40)]).forEach(([base = 1, power = 0]) => {
      const expected = Math.pow(base, power);
      if (Math.abs(Math.log2(expected)) >= 1000) return;
      const scaled = scaledPowOfScaled({ mantissa: base * 2 ** 600, exponent: -600 }, ddOf(power));
      assert.ok(relativeError(plainValue(scaled), expected) < 1e-13, `${base}^${power}`);
    });
    // (3·2^−1080)^0.7: 0.7·(log2 3 − 1080) bits.
    assert.ok(Math.abs(bits(scaledPowOfScaled({ mantissa: 3, exponent: -1080 }, ddOf(0.7))) - 0.7 * (Math.log2(3) - 1080)) < 1e-12);
  });
});

describe(`pair division and the Bessel lattice (seed ${SEED})`, () => {
  const random = seededRandom(SEED + 1);

  it("ddDivide's quotient times the divisor gives back the dividend to the pairs' precision", () =>
    Array.from({ length: TRIALS }, () => [between(random, -1e3, 1e3), between(random, -1e3, 1e3)]).forEach(([a = 1, b = 1]) => {
      const back = ddMultiply(ddDivide(ddOf(a), ddOf(b)), ddOf(b));
      assert.ok(Math.abs(back.hi - a + back.lo) <= 2 ** -100 * Math.abs(a), `${a} / ${b}`);
    }));

  it("ddDivide by 0 is not finite", () => assert.ok(!Number.isFinite(ddValue(ddDivide(ddOf(1), ddOf(0))))));

  it("J and Y keep the Wronskian J_(ν+1)·Y_ν − J_ν·Y_(ν+1) = 2/(πx)", () =>
    Array.from({ length: TRIALS }, () => [between(random, 0, 60), 10 ** between(random, 1.4, 3)]).forEach(([order = 0, x = 30]) => {
      const steps = Math.round(order);
      const mu = order - steps;
      const { values } = besselJLattice(mu, x, steps + 1);
      const [j, jNext] = [values[steps] ?? Number.NaN, values[steps + 1] ?? Number.NaN];
      const [y, yNext] = [besselYReal(order, x).value, besselYReal(order + 1, x).value];
      const size = Math.abs(jNext * y) + Math.abs(j * yNext) + besselEnvelope(x) ** 2;
      assert.ok(Math.abs(jNext * y - j * yNext - 2 / (Math.PI * x)) <= 1e-13 * size, `ν ${order}, x ${x}`);
    }));

  it("Y at a negative order agrees with its reflection through J and Y of the positive one", () =>
    Array.from({ length: TRIALS }, () => [between(random, 0, 40), 10 ** between(random, 1.4, 2.5)]).forEach(([order = 0, x = 30]) => {
      const steps = Math.round(order);
      const j = besselJLattice(order - steps, x, steps).values[steps] ?? Number.NaN;
      const expected = sinPi(order) * j + cosPi(order) * besselYReal(order, x).value;
      const { value, error } = besselYReal(-order, x);
      assert.ok(Math.abs(value - expected) <= 1e-12 * Math.max(Math.abs(expected), besselEnvelope(x)) + error, `ν ${order}, x ${x}`);
    }));

  it("asymptoticSum stops before its least term, or at once on a zero first term", () => {
    const halving = asymptoticSum(
      1,
      () => 0.5,
      () => 1,
    );
    assert.ok(Math.abs(halving.sum - 2) < 1e-15 && halving.least <= 2 ** -110 * 2);
    const turning = asymptoticSum(
      1,
      (k) => (k + 1) / 4,
      () => 1,
    );
    assert.deepEqual(turning, { sum: 1 + 0.25 + 0.125, least: 0.09375, terms: 3 });
    assert.deepEqual(
      asymptoticSum(
        0,
        () => 0.5,
        () => 1,
      ),
      { sum: 0, least: 0, terms: 0 },
    );
  });
});
