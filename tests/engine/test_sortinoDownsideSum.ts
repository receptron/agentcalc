// SORTINO over one large shortfall beside many small ones, whose squares a plain sum drops so that the answer
// depended on the order (#333). The pins are mpmath's, from tests/tools/generate_sortino_downside_sum_reference.py.
// The mean square is held to an exact BigInt oracle, the ratio to a bounded-error contract around the exact mean
// square, and the overflow decision to a stated rounding band. Generated cases print their seed; rerun with SORTINO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { downsideMeanSquare } from "../../src/engine/functions/downside-mean-square-math.ts";
import { sortinoRatio } from "../../src/engine/functions/risk-metrics-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { sampleMean } from "../../src/engine/functions/sampleMean.ts";
import { atMost, dyadicOf, exactSum, exactSumOfProducts, roundedQuotient, type Dyadic } from "./exactDyadic.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// The engine rounds its mean, root, √periods and quotient on the way, so a ratio can sit a couple of units from mpmath's.
const RELATIVE_UNITS = 2;
const TRIALS = 300;
const MAX_LENGTH = 3000;
const SCALE_EXPONENTS = [0, 7, 20, 34, 52, 60, 200, -200];
const GENERATED = 8;
// Below the double range's edges, where the mean square is worked on shifted shortfalls and rounds once.
const IN_RANGE_EXPONENTS = [0, 7, 20, 34, 52, 60, 100];
const ORACLE_TRIALS = 200;
const ORACLE_MAX_LENGTH = 400;
const TRIPLE_STEPS = 20;
const TRIPLE_STEP = 10;
// The mean square rounds once, then the root, the quotient, √periods and the product each round: measured under 3.
const CONTRACT_UNITS = 3;
// Within this many units of the largest double's last unit, finite or #NUM! follows the denominator's rounding.
const BAND_UNITS = 4;

interface Series {
  label: string;
  gain: number;
  large: number;
  small: number;
  count: number;
  target: number;
  periods: number;
  exact: number;
}

const series = (label: string, [gain, large, small, count, target, periods]: readonly number[], exact: number): Series => ({
  label,
  gain: gain ?? 0,
  large: large ?? 0,
  small: small ?? 0,
  count: count ?? 0,
  target: target ?? 0,
  periods: periods ?? 1,
  exact,
});

const GENERATED_EXACT = [
  0.03159114233713048, 0.07828186895157704, 0.16442631954423978, 0.3323299528189298, 0.6653459218504495, 1.33116701786496, 2.668411000578602,
  5.3617535071900635,
];

const PINNED: readonly Series[] = [
  series("issue", [1, -(2 ** -7), -(2 ** -34), 16381, 0, 1], 0.992216827016442),
  series("quarter units", [0.5, -0.25, -(2 ** -30), 5000, 0, 12], 0.048979087511507945),
  series("one large loss", [3, -1, -(2 ** -27), 3000, 0, 252], 0.5794554720545311),
  series("target above zero", [1, -0.5, 2 ** -10 - 2 ** -40, 4000, 2 ** -10, 1], 0.01571499566900754),
  ...Array.from({ length: GENERATED }, (_, k) =>
    series(`generated ${k}`, [1 + k / 8, -(2 ** -(k + 1)), -(2 ** -(k + 30)), 1000 + 997 * k, 0, 1], GENERATED_EXACT[k] ?? 0),
  ),
];

const returnsOf = ({ gain, large, small, count }: Series): number[] => [gain, large, ...Array<number>(count).fill(small)];

const relativeGap = (actual: number, expected: number): number => (actual === expected ? 0 : Math.abs(actual - expected) / Math.abs(expected));

function assertNear(actual: unknown, expected: number, label: string): void {
  assert.equal(typeof actual, "number", `${label}: ${String(actual)}`);
  assert.ok(relativeGap(Number(actual), expected) <= RELATIVE_UNITS * Number.EPSILON, `${label}: ${String(actual)} against ${String(expected)}`);
}

const shuffled = (values: readonly number[], random: Random): number[] =>
  values.reduce(
    (order, _, index) => {
      const swap = index + Math.floor(random() * (order.length - index));
      [order[index], order[swap]] = [order[swap] ?? 0, order[index] ?? 0];
      return order;
    },
    [...values],
  );

const drawnReturn = (random: Random): number => (random() - 0.5) * 2 ** -pick(random, SCALE_EXPONENTS);

describe("SORTINO's downside deviation keeps small squares beside a large one", () => {
  it("matches mpmath in the given order and reversed", () => {
    PINNED.forEach((pinned) => {
      const returns = returnsOf(pinned);
      assertNear(sortinoRatio(returns, pinned.target, pinned.periods), pinned.exact, pinned.label);
      assertNear(sortinoRatio([...returns].reverse(), pinned.target, pinned.periods), pinned.exact, `${pinned.label} reversed`);
    });
  });

  it("gives the same mean square whatever the order of the returns, over generated series (seed printed)", () => {
    const seed = Number(process.env["SORTINO_SEED"] ?? Date.now() % 1_000_000);
    console.log(`SORTINO_SEED=${seed}`);
    forTrials(seed, TRIALS, (random) => {
      const returns = Array.from({ length: 2 + Math.floor(random() * MAX_LENGTH) }, () => drawnReturn(random));
      const given = downsideMeanSquare(returns);
      [shuffled(returns, random), [...returns].reverse(), [...returns].sort((a, b) => a - b)].forEach((order) => {
        assert.ok(relativeGap(downsideMeanSquare(order), given) <= RELATIVE_UNITS * Number.EPSILON, `seed ${seed}: ${String(given)}`);
      });
    });
  });
});

describe("the mean square beside values a sum cannot carry", () => {
  it("keeps the plain sum's ∞ and NaN, which the rescue and the errors key on", () => {
    assert.equal(downsideMeanSquare([1, -Infinity, -1]), Infinity);
    assert.equal(downsideMeanSquare([-1e200, -1e200]), Infinity);
    assert.equal(downsideMeanSquare([-1.3e154, -1.3e154, -1.3e154]), Infinity, "a plain sum past the largest double, though its mean is not");
    assert.ok(Number.isNaN(downsideMeanSquare([1, Number.NaN, -1])));
  });

  it("keeps SORTINO's errors in main's order", () => {
    assert.equal(sortinoRatio([1, 2], 0, 1), DIV_ZERO_ERROR);
    assert.equal(sortinoRatio([1, -1], 0, 0), NUM_ERROR);
    assert.equal(sortinoRatio([1, 2], 0, 0), NUM_ERROR);
    assert.equal(sortinoRatio([1, -Infinity], 0, 1), NUM_ERROR);
  });
});

const shortfallsOf = (returns: readonly number[], target: number): number[] => returns.map((value) => Math.min(value - target, 0));

const exactSquares = (shortfalls: readonly number[]): Dyadic => exactSumOfProducts(0, shortfalls, shortfalls);

const times = (left: Dyadic, right: Dyadic): Dyadic => ({ integer: left.integer * right.integer, power: left.power + right.power });

/** Whether |ratio| is within CONTRACT_UNITS of |mean| · √(periods · n / Σ s²), squared so the comparison is exact. */
function withinContract(ratio: number, mean: number, periods: number, shortfalls: readonly number[]): boolean {
  const magnitude = dyadicOf(Math.abs(ratio));
  const slack: Dyadic = { integer: BigInt(CONTRACT_UNITS), power: magnitude.power };
  const [low, high] = [exactSum(magnitude, { integer: -slack.integer, power: slack.power }), exactSum(magnitude, slack)];
  const squares = exactSquares(shortfalls);
  const target = times(times(dyadicOf(mean), dyadicOf(mean)), times(dyadicOf(periods), { integer: BigInt(shortfalls.length), power: 0 }));
  return Math.sign(ratio) === Math.sign(mean) && atMost(times(times(low, low), squares), target) && atMost(target, times(times(high, high), squares));
}

const triples = (): number[][] => {
  const steps = Array.from({ length: TRIPLE_STEPS }, (_, at) => -(at + 1) / TRIPLE_STEP);
  return steps.flatMap((a) => steps.flatMap((b) => steps.map((c) => [a, b, c])));
};

function generatedSeries(seed: number): number[][] {
  const series: number[][] = [];
  forTrials(seed, ORACLE_TRIALS, (random) => {
    const scale = (): number => 2 ** -pick(random, IN_RANGE_EXPONENTS);
    series.push(Array.from({ length: 2 + Math.floor(random() * ORACLE_MAX_LENGTH) }, () => (random() - 0.45) * scale()));
  });
  return series;
}

function checkSeries(returns: readonly number[], label: string): void {
  const shortfalls = shortfallsOf(returns, 0);
  const exact = roundedQuotient(exactSquares(shortfalls), shortfalls.length);
  const ratio = sortinoRatio(returns, 0, 1);
  if (typeof ratio === "number" && exact !== 0) {
    assert.ok(withinContract(ratio, sampleMean(returns), 1, shortfalls), `${label}: ratio ${String(ratio)} of ${returns.join(",")}`);
  }
  assert.equal(downsideMeanSquare(returns), exact, `${label}: mean square of ${returns.join(",")}`);
}

describe("the mean square rounds once, and the ratio stays within its contract", () => {
  it("over every ordered triple of −i/10", () => {
    triples().forEach((returns) => checkSeries(returns, "triple"));
  });

  it("over generated series in the double range (seed printed)", () => {
    const seed = Number(process.env["SORTINO_SEED"] ?? Date.now() % 1_000_000);
    console.log(`SORTINO_SEED=${seed}`);
    generatedSeries(seed).forEach((returns) => checkSeries(returns, `seed ${seed}`));
  });
});

const NEAR_OVERFLOW = [
  { label: "finite, #NUM! before", gain: 2 ** 1023, small: 2 ** -29, answer: 1.7976931348623151e308, distance: -2.999999999999998 },
  { label: "#NUM!, finite before", gain: 8.988465674311588e307, small: 1.5 * 2 ** -29, answer: NUM_ERROR, distance: 0.6250000000000033 },
];

const NEAR_OVERFLOW_COUNT = 14;
const NEAR_OVERFLOW_PERIODS = 4;
const CORRECTION_COUNT = 16381;
const CORRECTION_OVERFLOW = [-1.3407807929942596e154, ...Array<number>(CORRECTION_COUNT).fill(-(2 ** 485))];

describe("the mean square near the ends of the double range", () => {
  it("decides finite or #NUM! by the denominator's rounding within the band around the largest double", () => {
    NEAR_OVERFLOW.forEach(({ label, gain, small, answer, distance }) => {
      const returns = [gain, -0.25, ...Array<number>(NEAR_OVERFLOW_COUNT).fill(-small)];
      assert.deepEqual(sortinoRatio(returns, 0, NEAR_OVERFLOW_PERIODS), answer, label);
      assert.ok(Math.abs(distance) <= BAND_UNITS, `${label}: ${String(distance)} units from the threshold`);
    });
  });

  it("keeps the plain square where the mean square is subnormal, as restoring the shift there would round twice", () => {
    const shortfall = -4.1584008470136244e-162;
    assert.equal(downsideMeanSquare([shortfall]), roundedQuotient(exactSquares([shortfall]), 1));
  });

  it("keeps the small squares where only the compensation would overflow", () => {
    assert.equal(downsideMeanSquare(CORRECTION_OVERFLOW), 1.0973587686875536e304);
    assertNear(sortinoRatio(CORRECTION_OVERFLOW, 0, 1), -0.007813930438710592, "correction overflow");
    assertNear(sortinoRatio([...CORRECTION_OVERFLOW].reverse(), 0, 1), -0.007813930438710592, "correction overflow reversed");
  });
});
