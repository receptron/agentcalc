// The real odd root of a negative base: which exponents count, and the answer's value.
// The generated check: a negative base has an answer exactly when the exponent's reciprocal reads as an
// odd integer, and it is minus the magnitude's power. Rerun with ODD_ROOT_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOddRootExponent, oddRootPower } from "../../src/engine/oddRoot.ts";
import { power } from "../../src/engine/math-ops.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("isOddRootExponent", () => {
  it("counts 1/odd, either sign, read to 15 significant digits", () => {
    [1 / 3, -1 / 3, 1 / 5, 1 / 7, 1 / 1001, 1 / 99999, 1 / 1000001, 0.333333333333333, 2 / 6].forEach((exponent) =>
      assert.ok(isOddRootExponent(exponent), String(exponent)),
    );
  });

  it("refuses 1/even, m/n, and a reciprocal off an integer in the first 15 digits", () => {
    [1 / 2, 1 / 6, 2 / 3, 3 / 7, 1 / 1.5, 0.3333333333, 0.333, 1 / 3 + 1e-12, 1 / 3 + 1e-15, 1.5].forEach((exponent) =>
      assert.ok(!isOddRootExponent(exponent), String(exponent)),
    );
  });

  it("refuses 0, infinities, NaN, and a reciprocal too large for 15 digits to end in an odd digit", () => {
    [0, -0, Infinity, -Infinity, Number.NaN, 1e-300, 1 / (2 ** 53 + 1)].forEach((exponent) => assert.ok(!isOddRootExponent(exponent), String(exponent)));
  });
});

describe("oddRootPower and power of a negative base", () => {
  it("is minus the magnitude to the exponent as written", () => {
    assert.equal(oddRootPower(-8, 1 / 3), -2);
    assert.equal(oddRootPower(-32, 1 / 5), -2);
    assert.equal(oddRootPower(-8, -1 / 3), -0.5);
    assert.equal(oddRootPower(-8, 0.333333333333333), -Math.pow(8, 0.333333333333333));
    assert.equal(power(-1, 1 / 3), -1);
  });

  it("is null, and power #NUM!, without an odd root", () => {
    assert.equal(oddRootPower(-8, 2 / 3), null);
    assert.equal(power(-8, 1 / 6), NUM_ERROR);
    assert.equal(power(-8, 1.5), NUM_ERROR);
  });
});

const baseSeed = Number(process.env["ODD_ROOT_SEED"] ?? Date.now() % 1_000_000);
const CASES = 2000;
const LARGEST_INDEX = 2_000_000;
const LARGEST_NUMERATOR = 9;
const DECADES = 300;
const SMALLEST_NUDGE = 1e-12;
const LARGEST_NUDGE = 1e-9;

/** A non-integer exponent, and whether its reciprocal is an odd integer, known from how it is built. */
interface Exponent {
  value: number;
  oddRoot: boolean;
}

const whole = (random: Random, largest: number): number => 1 + Math.floor(random() * largest);
const magnitude = (random: Random): number => Math.pow(10, (random() * 2 - 1) * DECADES);
const isOdd = (n: number): boolean => n % 2 === 1;

const exponents: readonly ((random: Random) => Exponent)[] = [
  (random) => {
    const n = whole(random, LARGEST_INDEX) + 1;
    return { value: (random() < 0.5 ? 1 : -1) / n, oddRoot: isOdd(n) };
  },
  (random) => {
    const [m, n] = [whole(random, LARGEST_NUMERATOR) + 1, whole(random, LARGEST_INDEX)];
    return { value: m / n, oddRoot: n % m === 0 && isOdd(n / m) };
  },
  (random) => {
    const nudge = SMALLEST_NUDGE + random() * (LARGEST_NUDGE - SMALLEST_NUDGE);
    return { value: 1 / (whole(random, LARGEST_INDEX) * (1 + nudge)), oddRoot: false };
  },
];

describe(`a negative base to a non-integer exponent (seed ${baseSeed})`, () => {
  it("answers exactly when the reciprocal is an odd integer, and the answer is odd in the base", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [base, exponent] = [magnitude(random), pick(random, exponents)(random)];
      if (Number.isInteger(exponent.value)) return;
      const label = `(-${base})^${exponent.value}`;
      assert.equal(power(-base, exponent.value), exponent.oddRoot ? -Math.pow(base, exponent.value) : NUM_ERROR, label);
    });
  });
});
