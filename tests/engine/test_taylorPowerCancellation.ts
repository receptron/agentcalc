/**
 * TAYLOR of a power a^r whose Miller recurrence, p_k = Σ ((r + 1)·j − k)·a_j·p_(k−j) / (k·a₀), sums terms of both signs
 * far larger than its answer, as from a start a₀ tiny beside the later coefficients, and answered a wrong 0 or a wrong
 * normal value (#651); every coefficient is now checked against the exact series. Reference values from tests/tools/generate_taylor_power_cancellation_reference.py (mpmath); the
 * generated check compares whole powers of positive dyadic polynomials with their exact expansion. Rerun it with
 * TAYLOR_POWER_CANCEL_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { powerSeries } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { nearestDouble, rationalOf, type Rational } from "./exactRational.ts";
import { forTrials, type Random } from "./seededRandom.ts";

interface Reference {
  formula: string;
  coefficients: (number | null)[];
}

const SEED = Number(process.env["TAYLOR_POWER_CANCEL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 1000;
const RELATIVE_TOLERANCE = 2 ** -40;
const SMALLEST_NORMAL = 2 ** -1022;
const LONGEST = 6;
const LARGEST_POWER = 5;
// Each coefficient a small whole number times 2^e, the start further below 1 than the rest by up to START_DROP powers.
const MANTISSAS = 8;
const EXPONENT_SPREAD = 600;
const START_DROP = 300;

const REFERENCE: Reference[] = JSON.parse(readFileSync(new URL("./fixtures/taylor-power-cancellation-reference.json", import.meta.url), "utf8"));

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");
const isClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference);

describe("TAYLOR of a power whose Miller recurrence cancels (#651)", () => {
  REFERENCE.forEach(({ formula, coefficients }) => {
    it(formula, () => {
      const answer = spilledColumnBeside(formula, [[0]]);
      // A coefficient outside the normal doubles can make the series #NUM!; one inside must then be right.
      if (!isNumbers(answer)) return assert.ok(coefficients.includes(null), `${formula}: ${JSON.stringify(answer)}`);
      coefficients.forEach((reference, k) => {
        if (reference !== null) assert.ok(isClose(answer[k] ?? Number.NaN, reference), `${formula} at k = ${k}: ${answer[k]}, mpmath ${reference}`);
      });
    });
  });

  it("answers the issue's x⁴ coefficient, a₂² = 25·2^−102", () => {
    assert.equal(spilledColumnBeside("=TAYLOR(LAMBDA(x,POWER(5*2^(-293)+7*2^(111)*x+5*2^(-51)*x^2,2)),0,4)", [[0]])[4], 25 * 2 ** -102);
  });

  // At x⁴ the step's terms, 2·a₁²·a₂ apart, cancel to 4·a₀·a₂²: a ratio a₁²/(2·a₀·a₂) = 15000 rounds the plain sum
  // about 2^−39 off, past the limit, so the exact 0.09 stands, while x's plain 6.000000000000001, within it, stays; a
  // ratio near 1700 (a₁ = 10) leaves x⁴'s plain 0.09000000000002117 within the limit, so it stays.
  it("keeps a plain coefficient within the limit of the exact one and replaces one past it", () => {
    const past = powerSeries([0.1, 30, 0.3, 0, 0], 2);
    assert.equal(past?.[4], 0.09);
    assert.equal(past?.[1], 6.000000000000001);
    assert.equal(powerSeries([0.1, 10, 0.3, 0, 0], 2)?.[4], 0.09000000000002117);
    // Exactly at the limit: x⁴ is 1, and the plain 1 − 2^−40 stands.
    assert.equal(powerSeries([1 + 2 ** -40, 256, 1, 0, 0], 2)?.[4], 1 - 2 ** -40);
  });

  // A subnormal or 0 exact coefficient is a reference too: x⁴ of the first is the smallest subnormal, where the plain
  // route answered 0; x⁵ of the second, past the square's degree, is 0, where it answered about −1.7E−11.
  it("takes a subnormal or zero exact coefficient over a plain one off it", () => {
    assert.equal(powerSeries([2 ** 200, 1, 2 ** -537, 0, 0], 2)?.[4], Number.MIN_VALUE);
    assert.equal(powerSeries([0.1, 30, 0.3, 0, 0, 0], 2)?.[5], 0);
  });

  // Each cancellation carries the errors of the steps before it, so a series whose every step cancels mildly drifts
  // past the limit (19.20529211068023 at x²⁰ of the first); the weight r + 1 rounds and a cancellation multiplies that
  // (the second); and a step whose terms are subnormal rounds its comparison to 0 = 0.
  it("checks every coefficient against the exact series, whatever the cause of its error", () => {
    assert.ok(isClose(Number(spilledColumnBeside("=TAYLOR(LAMBDA(x,(0.1+x/(1-x))^2),0,20)", [[0]])[20]), 19.2));
    assert.ok(isClose(Number(spilledColumnBeside("=TAYLOR(LAMBDA(x,(0.1+0.2*x+0.1*x^2)^2.25),0,50)", [[0]])[50]), -5.478116663277697e-11));
    assert.ok(isClose(Number(spilledColumnBeside("=TAYLOR(LAMBDA(x,(3+15*x+30*x^2+30*x^3+15*x^4+3*x^5)^(-1)),0,40)", [[0]])[40]), 45250.333333333336));
    assert.ok(isClose(powerSeries([1, 1, -0.0001425], 1.0003)?.[2] ?? Number.NaN, 7.50224999998348e-6));
    assert.equal(spilledColumnBeside("=TAYLOR(LAMBDA(x,(2^(-120)+2^(-270)*x+2^(-500)*x^2)^2),0,4)", [[0]])[4], 2 ** -1000);
    assert.equal(spilledColumnBeside("=TAYLOR(LAMBDA(x,(2^(-120)+2^(-270)*x+2^(-510)*x^2)^2),0,4)", [[0]])[4], 2 ** -1020);
  });

  // x⁴ is 2^1024, past the largest double: the exact series' Infinity is no reference a plain value can be within.
  it("keeps no plain coefficient beside an exact one that overflows", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,(2^(-60)+2^254*x+2^512*x^2)^2),0,4)", [[0]]), ["#NUM!"]);
    assert.equal(powerSeries([2 ** -60, 2 ** 254, 2 ** 512, 0, 0], 2)?.[4], Number.POSITIVE_INFINITY);
  });

  // x⁴'s terms cancel to about a hundredth of themselves, and the plain coefficient is within the limit of the exact
  // one, so every plain coefficient stands, though the exact route differs in the last digits.
  it("keeps a plain coefficient within the limit where its step cancels", () => {
    assert.deepEqual(
      powerSeries([4.625, -12.390625, 7.609375, 0, 0, 0], 1.5),
      [9.946438590018037, -39.97056994198126, 51.31769892231743, -20.927778717106854, 0.08287718848816279, 0.11101623390390725],
    );
  });
});

interface Dyadic {
  integer: bigint;
  power: number;
}

const dyadicOf = (value: number): Dyadic => {
  const { numerator, denominator } = rationalOf(value);
  return { integer: numerator, power: -(denominator.toString(2).length - 1) };
};

const dyadicTimes = (a: Dyadic, b: Dyadic): Dyadic => ({ integer: a.integer * b.integer, power: a.power + b.power });

function dyadicPlus(a: Dyadic, b: Dyadic): Dyadic {
  const power = Math.min(a.power, b.power);
  return { integer: (a.integer << BigInt(a.power - power)) + (b.integer << BigInt(b.power - power)), power };
}

/** a^n's coefficients up to a's length, exactly, by repeated Cauchy products. */
function exactWholePower(a: readonly number[], n: number): Dyadic[] {
  const terms = a.map(dyadicOf);
  const one = terms.map((_, k): Dyadic => ({ integer: k === 0 ? 1n : 0n, power: 0 }));
  return Array.from({ length: n }).reduce<Dyadic[]>(
    (power) =>
      power.map((_, k) =>
        terms.slice(0, k + 1).reduce<Dyadic>((total, term, j) => dyadicPlus(total, dyadicTimes(term, power[k - j] ?? ZERO)), { integer: 0n, power: 0 }),
      ),
    one,
  );
}

const ZERO: Dyadic = { integer: 0n, power: 0 };

const asRational = ({ integer }: Dyadic): Rational => ({ numerator: integer, denominator: 1n });

/** A polynomial of positive coefficients, each a small whole number times a power of two, its start far below the rest. */
function positiveDyadicSeries(random: Random): number[] {
  const length = 2 + Math.floor(random() * (LONGEST - 1));
  const coefficient = (drop: number): number =>
    (1 + Math.floor(random() * MANTISSAS)) * 2 ** (Math.floor(random() * EXPONENT_SPREAD) - EXPONENT_SPREAD / 2 - drop);
  return Array.from({ length }, (_, k) => coefficient(k === 0 ? Math.floor(random() * START_DROP) : 0));
}

describe("whole powers of positive dyadic polynomials against their exact expansion", () => {
  it(`answers every coefficient that is a normal double within the limit of it (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const a = positiveDyadicSeries(random);
      const n = 2 + Math.floor(random() * (LARGEST_POWER - 1));
      const exact = exactWholePower(a, n).map((value) => nearestDouble(asRational(value), value.power));
      if (!exact.every((value) => Number.isFinite(value) && Math.abs(value) >= SMALLEST_NORMAL)) return;
      const answer = powerSeries(a, n) ?? [];
      exact.forEach((value, k) =>
        assert.ok(isClose(answer[k] ?? Number.NaN, value), `seed ${SEED}: ${JSON.stringify(a)}^${n} at k = ${k}: ${answer[k]}, exact ${value}`),
      );
    });
  });
});
