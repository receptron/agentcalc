// SORTINO where a plain sum of squared shortfalls drops small squares, or a rounded quotient leaves the double range
// before √periods brings it back (#333). Pinned values are mpmath's, from
// tests/tools/generate_sortino_downside_sum_reference.py; the mean square, the ratio and the overflow decision are
// also held to the BigInt oracle in exactDyadic.ts, which shares no code with the engine. Generated cases print their
// seed; rerun one with SORTINO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nearestOf, ratio, UNIT_EXPONENT } from "../../src/engine/functions/exactRational.ts";
import { sortinoRatio } from "../../src/engine/functions/risk-metrics-math.ts";
import { sampleMean } from "../../src/engine/functions/sampleMean.ts";
import { downsideSquares } from "../../src/engine/functions/sortino-ratio-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { atMost, dyadicOf, exactSum, exactSumOfProducts, roundedQuotient, type Dyadic } from "./exactDyadic.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// Against the fully exact ratio the engine's mean, a plain sum, adds its own rounding.
const RELATIVE_UNITS = 2;
const TRIALS = 200;
const MAX_LENGTH = 400;
const WIDE_EXPONENTS = [0, 7, 20, 34, 52, 60, 200, -200, 500, -500, 530, 1000, -1000];
const IN_RANGE_EXPONENTS = [0, 7, 20, 34, 52, 60, 100];
const PERIODS = [1, 0.25, 3, 4, 12, 252, 1.000000029802322, 0.01, 1e5];
const NEAR_OVERFLOW_PERIODS = [0.25, 3, 4];
const NEAR_OVERFLOW_STEPS = 20;
const TRIPLE_STEPS = 20;
const TRIPLE_STEP = 10;
// Within this many of the largest double's last units of the threshold, the fully exact class may differ; only where
// the engine's mean rounds within it, which a plain sum need not (see the dropped-gains snapshot).
const BAND_UNITS = 1;
const MEAN_SQUARE_UNITS = 2 * UNIT_EXPONENT;
const TIE_THIRD = 3002399751580331;
const TIE_PERIODS = 4.5;

const seedOf = (): number => {
  const seed = Number(process.env["SORTINO_SEED"] ?? Date.now() % 1_000_000);
  console.log(`SORTINO_SEED=${seed}`);
  return seed;
};

const series = (gain: number, large: number, small: number, count: number): number[] => [gain, large, ...Array<number>(count).fill(small)];
const scaled = (values: readonly number[], power: number): number[] => values.map((value) => value * 2 ** power);

const EXACT: readonly (readonly [string, number[], number, number, number])[] = [
  ["issue", series(1, -(2 ** -7), -(2 ** -34), 16381), 0, 1, 0.992216827016442],
  ["quarter units", series(0.5, -0.25, -(2 ** -30), 5000), 0, 12, 0.048979087511507945],
  ["one large loss", series(3, -1, -(2 ** -27), 3000), 0, 252, 0.5794554720545311],
  ["target above zero", series(1, -0.5, 2 ** -10 - 2 ** -40, 4000), 2 ** -10, 1, 0.01571499566900754],
  ...[
    0.03159114233713048, 0.07828186895157704, 0.16442631954423978, 0.3323299528189298, 0.6653459218504495, 1.33116701786496, 2.668411000578602,
    5.3617535071900635,
  ].map((exact, k): readonly [string, number[], number, number, number] => [
    `generated ${k}`,
    series(1 + k / 8, -(2 ** -(k + 1)), -(2 ** -(k + 30)), 1000 + 997 * k),
    0,
    1,
    exact,
  ]),
];

const MIDPOINT_BIT = [-1, -5 * 2 ** -28, -3 * 2 ** -28, -2 * 2 ** -28, -(2 ** -28), -(2 ** -28), -(2 ** -60), 0];
const UNDERFLOWING_SHIFTED_SQUARE = [-1, -(2 ** -600), -(2 ** -27), -(2 ** -27)];
const SUBNORMAL_BOUNDARY = scaled([-(1 - 2 ** -53), -(1 - 2 ** -53), -1], -511);
const CORRECTION_OVERFLOW = [-1.3407807929942596e154, ...Array<number>(16381).fill(-(2 ** 485))];
const GAIN = 8.988465674311588e307;

const MEAN_SQUARES: readonly (readonly [string, number[], number])[] = [
  ["midpoint bit", MIDPOINT_BIT, 0.12500000000000008],
  ["underflowing shifted square", UNDERFLOWING_SHIFTED_SQUARE, 0.25000000000000006],
  ["subnormal boundary", SUBNORMAL_BOUNDARY, 2.225073858507201e-308],
  ["correction overflow", CORRECTION_OVERFLOW, 1.0973587686875536e304],
];

// The plain mean over the plain deviation underflows before periods brings it back.
const UNANNUALISED_UNDERFLOW = [-(2 ** 500), 2 ** 500, 2 ** -700];

// The engine's own answers, each the double nearest its mean · √(periods · n / Σs²); Infinity stands for #NUM!.
const ENGINE: readonly (readonly [string, number[], number, number])[] = [
  ["issue reversed", [...series(1, -(2 ** -7), -(2 ** -34), 16381)].reverse(), 1, 0.992216827016442],
  ["quotient overflow, quarter periods", series(GAIN, -0.125, -1.5 * 2 ** -30, 14), 0.25, 8.98846567431158e307],
  ["2^1023, quarter periods", series(2 ** 1023, -0.125, -(2 ** -30), 14), 0.25, 8.988465674311577e307],
  ["2^1023, 254 small losses, 4 periods", series(2 ** 1023, -1 / 16, -(2 ** -31), 254), 4, 1.7976931348623033e308],
  ["2^1023, 4 periods", series(2 ** 1023, -0.25, -(2 ** -29), 14), 4, 1.7976931348623153e308],
  ["Codex's second gain, 4 periods", series(GAIN, -0.25, -1.5 * 2 ** -29, 14), 4, Infinity],
  ["non-square periods", [35.333306666666665, -4, ...Array<number>(10).fill(-9.516232010235183e-8), 0, 0, 0, 0], 1.000000029802322, 1.958331636371625],
  ["shifted shortfalls", scaled([-0.1, -0.1, -0.4], 600), 1, -0.816496580927726],
  ["correction overflow", CORRECTION_OVERFLOW, 1, -0.007813930438710594],
  ["correction overflow reversed", [...CORRECTION_OVERFLOW].reverse(), 1, -0.007813930438710592],
  ["unannualised underflow, periods 2^1000", UNANNUALISED_UNDERFLOW, 2 ** 1000, 1.0975957275546377e-211],
  ["unannualised underflow, periods 2^300", UNANNUALISED_UNDERFLOW, 2 ** 300, 4.785683e-317],
  ["mean square: midpoint bit", MIDPOINT_BIT, 1, -0.3535534063983419],
  ["mean square: underflowing shifted square", UNDERFLOWING_SHIFTED_SQUARE, 1, -0.5000000074505806],
  ["mean square: subnormal boundary", SUBNORMAL_BOUNDARY, 1, -1],
];

const shortfallsOf = (excess: readonly number[]): number[] => excess.map((value) => Math.min(value, 0));
const meanSquareOf = (excess: readonly number[]): number => nearestOf(ratio(downsideSquares(excess), BigInt(excess.length)), MEAN_SQUARE_UNITS);
const oracleMeanSquare = (excess: readonly number[]): number => {
  const shortfalls = shortfallsOf(excess);
  return roundedQuotient(exactSumOfProducts(0, shortfalls, shortfalls), shortfalls.length);
};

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

const drawnSeries = (random: Random, exponents: readonly number[]): number[] =>
  Array.from({ length: 2 + Math.floor(random() * MAX_LENGTH) }, () => (random() - 0.45) * 2 ** -pick(random, exponents));

const triples = (): number[][] => {
  const steps = Array.from({ length: TRIPLE_STEPS }, (_, at) => -(at + 1) / TRIPLE_STEP);
  return steps.flatMap((a) => steps.flatMap((b) => steps.map((c) => [a, b, c])));
};

const times = (left: Dyadic, right: Dyadic): Dyadic => ({ integer: left.integer * right.integer, power: left.power + right.power });
const whole = (count: number): Dyadic => ({ integer: BigInt(count), power: 0 });
const squared = (value: Dyadic): Dyadic => times(value, value);

const SIGNIFICAND_TOP = 1n << 52n;
const SMALLEST_POWER = -1074;

/** The doubles just below and above a positive double held as integer · 2^power. */
function neighbours({ integer, power }: Dyadic): [Dyadic, Dyadic] {
  const below = integer === SIGNIFICAND_TOP && power > SMALLEST_POWER ? { integer: 2n * integer - 1n, power: power - 1 } : { integer: integer - 1n, power };
  return [below, { integer: integer + 1n, power }];
}

const midpoint = (left: Dyadic, right: Dyadic): Dyadic => {
  const { integer, power } = exactSum(left, right);
  return { integer, power: power - 1 };
};

/** Whether `answer` is the double nearest mean · √(periods · n / Σs²): between the midpoints to its two neighbours,
 *  checked squared; a tie at a midpoint is the answer's only where its significand is even. */
function isNearest(answer: number, mean: number, periods: number, excess: readonly number[]): boolean {
  if (mean === 0) return Object.is(answer, mean);
  const magnitude = dyadicOf(Math.abs(answer));
  const [below, above] = neighbours(magnitude).map((neighbour) => midpoint(neighbour, magnitude));
  const shortfalls = shortfallsOf(excess);
  const squares = exactSumOfProducts(0, shortfalls, shortfalls);
  const target = times(squared(dyadicOf(mean)), times(dyadicOf(periods), whole(excess.length)));
  const [low, high] = [times(squared(below ?? magnitude), squares), times(squared(above ?? magnitude), squares)];
  const even = magnitude.integer % 2n === 0n;
  const aboveLow = even ? atMost(low, target) : !atMost(target, low);
  const belowHigh = even ? atMost(target, high) : !atMost(high, target);
  return Math.sign(answer) === Math.sign(mean) && aboveLow && belowHigh;
}

describe("SORTINO's downside deviation keeps small squares beside a large one", () => {
  it("matches mpmath's fully exact ratio in the given order and reversed", () => {
    EXACT.forEach(([label, returns, target, periods, exact]) => {
      assertNear(sortinoRatio(returns, target, periods), exact, label);
      assertNear(sortinoRatio([...returns].reverse(), target, periods), exact, `${label} reversed`);
    });
  });

  it("gives each pinned series the double nearest its mean · √(periods · n / Σs²)", () => {
    ENGINE.forEach(([label, returns, periods, expected]) => {
      assert.deepEqual(sortinoRatio(returns, 0, periods), Number.isFinite(expected) ? expected : NUM_ERROR, label);
    });
  });
});

describe("the mean of the squared shortfalls is exact, rounded once", () => {
  it("matches the pinned and oracle values where a pair or a shifted sum lost a bit", () => {
    MEAN_SQUARES.forEach(([label, excess, expected]) => {
      assert.equal(meanSquareOf(excess), expected, label);
      assert.equal(oracleMeanSquare(excess), expected, `${label}: oracle`);
    });
  });

  it("matches the oracle over every ordered triple of −i/10 and over generated series across the range (seed printed)", () => {
    triples().forEach((excess) => assert.equal(meanSquareOf(excess), oracleMeanSquare(excess), excess.join(",")));
    const seed = seedOf();
    forTrials(seed, TRIALS, (random) => {
      const excess = drawnSeries(random, WIDE_EXPONENTS);
      assert.equal(meanSquareOf(excess), oracleMeanSquare(excess), `seed ${seed}`);
    });
  });

  it("is the same exact sum whatever the order of the returns (seed printed)", () => {
    const seed = seedOf();
    forTrials(seed, TRIALS, (random) => {
      const excess = drawnSeries(random, WIDE_EXPONENTS);
      const given = downsideSquares(excess);
      [shuffled(excess, random), [...excess].reverse(), [...excess].sort((a, b) => a - b)].forEach((order) => {
        assert.equal(downsideSquares(order), given, `seed ${seed}`);
      });
    });
  });
});

function checkNearest(excess: readonly number[], periods: number, label: string): void {
  const answer = sortinoRatio(excess, 0, periods);
  if (shortfallsOf(excess).every((value) => value === 0)) return assert.equal(answer, DIV_ZERO_ERROR, label);
  assert.equal(typeof answer, "number", `${label}: ${String(answer)}`);
  assert.ok(isNearest(Number(answer), sampleMean(excess), periods, excess), `${label}: ${String(answer)} at periods ${String(periods)}`);
}

describe("the ratio is the double nearest the engine's mean · √(periods · n / Σs²)", () => {
  it("over every ordered triple of −i/10", () => {
    triples().forEach((excess) => checkNearest(excess, 1, excess.join(",")));
  });

  it("rejects a neighbour past the midpoint and the odd double at a tie", () => {
    assert.equal(isNearest(1, 1, 0.5 - 2 ** -54, [-1, 3]), false, "√(1 − 2⁻⁵³) lies below 1 − 2⁻⁵⁴");
    assert.equal(isNearest(0.9999999999999999, 1, 0.5 - 2 ** -54, [-1, 3]), true);
    // (2⁵³ + 1) / 3 · 2⁻⁵³ as the mean, at 4.5 periods over two returns: the exact ratio is 1 + 2⁻⁵³, a tie.
    const tie = [-1, 1 + TIE_THIRD * 2 ** -52];
    assert.equal(isNearest(1 + 2 ** -52, sampleMean(tie), TIE_PERIODS, tie), false);
    assert.equal(isNearest(1, sampleMean(tie), TIE_PERIODS, tie), true);
    assert.equal(sortinoRatio(tie, 0, TIE_PERIODS), 1);
  });

  it("over generated series in the double range, at square and non-square periods (seed printed)", () => {
    const seed = seedOf();
    forTrials(seed, TRIALS, (random) => checkNearest(drawnSeries(random, IN_RANGE_EXPONENTS), pick(random, PERIODS), `seed ${seed}`));
  });
});

// The overflow threshold, the largest double plus half its last unit, 2^1024 − 2^970, and that last unit, 2^971.
const THRESHOLD: Dyadic = { integer: (1n << 54n) - 1n, power: 970 };
const LAST_UNIT: Dyadic = { integer: 1n, power: 971 };

interface Side {
  exceeds: boolean;
  inBand: boolean;
}

/** Which side of the threshold left / scale lies, its square against the threshold's (and the band's) squared. */
function sideOf(left: Dyadic, scale: Dyadic): Side {
  const at = (units: number): Dyadic => times(squared(exactSum(THRESHOLD, times(whole(units), LAST_UNIT))), scale);
  return { exceeds: atMost(at(0), left), inBand: atMost(at(-BAND_UNITS), left) && atMost(left, at(BAND_UNITS)) };
}

const squaresOf = (excess: readonly number[]): Dyadic => {
  const shortfalls = shortfallsOf(excess);
  return exactSumOfProducts(0, shortfalls, shortfalls);
};

/** The engine-mean ratio's side: R² = m² · periods · n / Σs², m the engine's sampleMean. */
const engineMeanSide = (excess: readonly number[], periods: number): Side =>
  sideOf(times(squared(dyadicOf(sampleMean(excess))), times(dyadicOf(periods), whole(excess.length))), squaresOf(excess));

/** The fully exact ratio's side: R² = (Σx)² · periods / (n · Σs²). */
function exactSide(excess: readonly number[], periods: number): Side {
  const sum = excess.reduce<Dyadic>((total, value) => exactSum(total, dyadicOf(value)), { integer: 0n, power: 0 });
  return sideOf(times(squared(sum), dyadicOf(periods)), times(whole(excess.length), squaresOf(excess)));
}

/** Finite or #NUM! as the side says: a number, not any other error, on the finite side. */
function assertClass(answer: unknown, exceeds: boolean, label: string): void {
  if (exceeds) return assert.equal(answer, NUM_ERROR, label);
  assert.equal(typeof answer, "number", `${label}: ${String(answer)}`);
}

const nearStep = (random: Random): number => 1 + (Math.floor(random() * 2 * NEAR_OVERFLOW_STEPS) - NEAR_OVERFLOW_STEPS) * Number.EPSILON;
const NEAR_OVERFLOW_ZEROS = 14;
const GAIN_EXPONENTS = 20;
const LOWEST_GAIN_EXPONENT = 1000;

describe("finite or #NUM! near the largest double", () => {
  it("follows the engine-mean ratio exactly, over generated series on the plain-mean path, both sides at each periods (seed printed)", () => {
    const seed = seedOf();
    const sides = new Map<number, Set<boolean>>(NEAR_OVERFLOW_PERIODS.map((periods) => [periods, new Set<boolean>()]));
    forTrials(seed, TRIALS, (random) => {
      const periods = pick(random, NEAR_OVERFLOW_PERIODS);
      const gain = 2 ** (LOWEST_GAIN_EXPONENT + Math.floor(random() * GAIN_EXPONENTS)) * (1 + random());
      const loss = ((gain / Number.MAX_VALUE) * Math.sqrt(periods) * nearStep(random)) / 4;
      const excess = [gain, -loss, ...Array<number>(NEAR_OVERFLOW_ZEROS).fill(0)];
      const { exceeds } = engineMeanSide(excess, periods);
      sides.get(periods)?.add(exceeds);
      assertClass(sortinoRatio(excess, 0, periods), exceeds, `seed ${seed}: gain ${String(gain)}, loss ${String(loss)}, periods ${String(periods)}`);
    });
    sides.forEach((seen, periods) => assert.equal(seen.size, 2, `seed ${seed}: both sides at periods ${String(periods)}`));
  });

  it("follows the fully exact ratio outside the band, conditional on the engine mean rounding within it, for the pinned series", () => {
    ENGINE.slice(1, 6).forEach(([label, returns, periods]) => {
      const { exceeds, inBand } = exactSide(returns, periods);
      if (!inBand) assertClass(sortinoRatio(returns, 0, periods), exceeds, label);
      assertClass(sortinoRatio(returns, 0, periods), engineMeanSide(returns, periods).exceeds, `${label}: engine mean`);
    });
  });

  it("class-change snapshot where the engine mean drops terms: #NUM! on main, finite now against the fully exact class", () => {
    // The plain sum loses the 13 gains: the fully exact ratio lies past the threshold, the engine-mean ratio below it.
    const droppedGains = [2 ** 1023, -0.25, -3 * 2 ** -30, ...Array<number>(13).fill(2 ** 969)];
    assert.equal(sortinoRatio(droppedGains, 0, 4), Number.MAX_VALUE);
    assert.equal(exactSide(droppedGains, 4).exceeds, true);
  });

  it("class-change snapshot of a premature quotient overflow: #NUM! on main, finite now as the fully exact ratio is", () => {
    // The quotient 1E308 / 0.05 overflowed before √0.01 brought it back; the exact ratio lies far below the threshold.
    assert.equal(sortinoRatio([1e308, -0.1], 0, 0.01), 7.071067811865475e307);
    assert.equal(exactSide([1e308, -0.1], 0.01).exceeds, false);
  });
});

describe("SORTINO's errors and main's plain path", () => {
  it("keeps its errors in main's order", () => {
    assert.equal(sortinoRatio([1, 2], 0, 1), DIV_ZERO_ERROR);
    assert.equal(sortinoRatio([1, -1], 0, 0), NUM_ERROR);
    assert.equal(sortinoRatio([1, 2], 0, 0), NUM_ERROR);
    assert.equal(sortinoRatio([1, -Infinity], 0, 1), NUM_ERROR);
    assert.equal(sortinoRatio([], 0, 1), NUM_ERROR);
    assert.equal(sortinoRatio([1, -(2 ** -537), -(2 ** -538)], 0, Number.NaN), DIV_ZERO_ERROR, "main's plain squares underflow to 0");
  });

  it("keeps the sign of a zero engine mean, as main does", () => {
    assert.ok(Object.is(sortinoRatio([1, -1, -Number.MIN_VALUE], 0, 1), -0));
  });

  it("answers where the plain sum of squares overflows though the mean square does not", () => {
    assert.equal(sortinoRatio([-1.3e154, -1.3e154, -1.3e154], 0, 1), -1);
  });
});
