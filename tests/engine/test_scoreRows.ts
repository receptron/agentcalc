// The parts a sandwich covariance's middle is built from: exact scores from the design's whole numbers and refitted
// residuals, correctly rounded quotients, exact group and window sums, the Gram matrix with each coordinate's power of
// two carried apart.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { columnBits, exactDesign, isExactAffordable, refittedResiduals, scaledQuotient, wholeColumn } from "../../src/engine/functions/exact-scores-math.ts";
import { groupSums, PIECES_ROW_BUDGET, unitWeights, weightedGram, windowSums } from "../../src/engine/functions/score-rows-math.ts";
import { plainValue, type ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";
import { bitLength, dyadicOf } from "../../src/engine/functions/dyadic-sum-math.ts";

const SEED = 525;
// Columns 1 at their own index and this far below it elsewhere, so each whole number is long; with two groups of sums,
// only XᵀX over the rows and the rows' widths separate the two counts of rows.
const TALL_COLUMNS = 4;
const TALL_OFF_DIAGONAL = 2 ** -511;
const TWO_GROUPS = 2;
const TALL_AFFORDABLE_ROWS = 10_000;
const TALL_COSTLY_ROWS = 23_000;
const CASES = 300;
const MODULUS = 2 ** 31;
const MULTIPLIER = 1103515245;
const INCREMENT = 12345;
const LARGEST_SIZE = 4;
const WIDE_COLUMNS = 60;
const WIDE_POWERS = 2000;
// Weights alternately this power of two and its reciprocal: whole numbers twice its bits wide at the lowest one.
const WIDE_WEIGHT = 2 ** 1000;
// Scores whose products 2^160, 2^100, 2^40, −2^160 and −2^100, in that order and in one band, leave Sum2 carrying
// 2^100 + 2^40, which rounds the last away; exact pieces keep it.
const CARRIED_SCORES = [2 ** 80, 2 ** 50, 2 ** 20];
const CARRIED_REMAINDER = 2 ** 40;
// Wider than the span one coordinate's scores can share a power-of-two shift across.
const PAST_SHARED_SPAN = 500;
// A score whose square, restored from its shift, is below the normal doubles.
const UNDERFLOWING_POWER = 520;
// Scores of 2^-511 times these, whose squares sum to just below the smallest normal double, a first rounding to 53 bits
// landing on the midpoint below it.
const NEAR_NORMAL_UNIT = 2 ** -511;
const NEAR_NORMAL_SCORES = [1 - 2 ** -52, 2 ** -26, 2 ** -27, 2 ** -28, 2 ** -28, 2 ** -420];
const NEAR_NORMAL_SQUARES = (2 ** 52 - 1) * Number.MIN_VALUE;
const LONGEST_QUOTIENT_BITS = 3000;
// A plain sum of the mantissas' products rounds within this of the Gram matrix's compensated one.
const RELATIVE_SUM_ROUNDING = 1e-12;
// The quotient Codex measured 2.2 units off when each whole number was rounded before the division; Python's
// float(Fraction) gives this.
const MEASURED_QUOTIENT = 1.9675798317800441;
// Coordinates far apart in scale, each shared by its own rows, whose products stay within the doubles.
const FAR_POWERS = [400, -400, 0];

/** A linear congruential stream in [0, 1), so a failure reproduces from SEED. */
function streamFrom(seed: number): () => number {
  const state = { value: seed };
  return () => {
    state.value = (state.value * MULTIPLIER + INCREMENT) % MODULUS;
    return state.value / MODULUS;
  };
}

const randomColumn = (next: () => number, count: number): number[] => Array.from({ length: count }, () => (next() - 0.5) * 2 ** Math.floor(next() * 40 - 20));

const plain = (value: number) => ({ mantissa: value, exponent: 0 });

const asSums = (column: readonly number[]) => ({ rows: column.map((value) => [BigInt(value)]), power: 0, denominator: 1n });

const randomWhole = (next: () => number, bits: number): bigint =>
  Array.from({ length: Math.ceil(bits / 16) }).reduce<bigint>((sum) => (sum << 16n) + BigInt(Math.floor(next() * 2 ** 16)), 1n);

/** Whether m·2^x is within half a unit in its last place of numerator / denominator · 2^power: the gap and the half
 *  unit compared as whole numbers at the lowest power among them. */
function isCorrectlyRounded({ mantissa, exponent }: { mantissa: number; exponent: number }, numerator: bigint, denominator: bigint, power: number): boolean {
  const { integer, power: own } = dyadicOf(mantissa);
  const unit = own + exponent;
  const low = Math.min(unit - 1, power);
  const at = (value: bigint, from: number): bigint => value << BigInt(from - low);
  const gap = at(integer * denominator, unit) - at(numerator, power);
  return (gap < 0n ? -gap : gap) <= at(denominator, unit - 1);
}

describe("exact scores from the design's whole numbers (#525)", () => {
  it("reads values at one power exactly, and reduces XᵀX to its adjugate and determinant", () => {
    const next = streamFrom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const size = 1 + Math.floor(next() * LARGEST_SIZE);
      const design = Array.from({ length: size }, () => randomColumn(next, size + 2));
      design.forEach((column) => {
        const read = wholeColumn(column);
        read.integers.forEach((integer, i) => assert.equal(Number(integer) * 2 ** read.power, column[i]));
      });
      const exact = exactDesign(design.map(wholeColumn));
      assert.ok(exact !== null);
      const gram = exact.columns.map((left) =>
        exact.columns.map((right) => left.integers.reduce((sum, value, i) => sum + value * (right.integers[i] ?? 0n), 0n)),
      );
      gram.forEach((row, i) =>
        exact.adjugate.forEach((_, j) => {
          const product = row.reduce((sum, value, k) => sum + value * (exact.adjugate[k]?.[j] ?? 0n), 0n);
          assert.equal(product, i === j ? exact.determinant : 0n);
        }),
      );
    });
  });

  it("reads a column's width from its doubles as wholeColumn would give it", () => {
    const next = streamFrom(SEED);
    const samples = [[0], [1, 0, -3], [0.75, 1024], [Number.MIN_VALUE, 1], [Number.MAX_VALUE, 2 ** -1000], [2 ** 52 + 1, 0.5]];
    const generated = Array.from({ length: CASES }, () =>
      Array.from({ length: 3 }, () => (next() - 0.5) * 2 ** Math.floor(next() * WIDE_POWERS - WIDE_POWERS / 2)),
    );
    [...samples, ...generated].forEach((values) => {
      const widest = wholeColumn(values).integers.reduce((most, value) => Math.max(most, bitLength(value < 0n ? -value : value)), 1);
      assert.equal(columnBits(values), widest, values.join());
    });
  });

  it("calls a design with dependent columns singular, and rounds a quotient at any range", () => {
    assert.equal(
      exactDesign(
        [
          [1, 2],
          [2, 4],
        ].map(wholeColumn),
      ),
      null,
    );
    assert.equal(plainValue(scaledQuotient(1n, 3n, 0)), 1 / 3);
    const huge = (1n << 3000n) / 3n;
    assert.equal(plainValue(scaledQuotient(huge, 1n << 3000n, 0)), 1 / 3);
    assert.equal(plainValue(scaledQuotient(-1n, 1n, -1074)), -Number.MIN_VALUE);
    assert.deepEqual(scaledQuotient(0n, 7n, 0), { mantissa: 0, exponent: 0 });
  });
});

describe("the exact scores' work budget (#525)", () => {
  it("reads a small design exactly, and leaves a wide one with long mantissas to doubles", () => {
    const dummies = [0, 1, 2].map((j) => Array.from({ length: CASES }, (_, i) => (i % 3 === j ? 1 : 0)));
    assert.ok(isExactAffordable({ columns: dummies, factors: dummies[0] ?? [], refitted: true }, CASES));
    const wide = Array.from({ length: WIDE_COLUMNS }, (_, j) => Array.from({ length: CASES }, (_, i) => Math.sin(i * (j + 1) + j)));
    assert.ok(!isExactAffordable({ columns: wide, factors: wide[0] ?? [], refitted: false }, CASES));
  });

  it("counts XᵀX over every row and the design rows' widths in the budget, beside few sums", () => {
    const tallDesign = (rows: number): number[][] =>
      Array.from({ length: TALL_COLUMNS }, (_, j) => Array.from({ length: rows }, (_, i) => (i % TALL_COLUMNS === j ? 1 : TALL_OFF_DIAGONAL)));
    const affordable = (rows: number): boolean =>
      isExactAffordable({ columns: tallDesign(rows), factors: Array.from({ length: rows }, () => 1), refitted: true }, TWO_GROUPS);
    assert.ok(affordable(TALL_AFFORDABLE_ROWS));
    assert.ok(!affordable(TALL_COSTLY_ROWS));
  });

  it("counts a weighted fit's weights' widths in the budget (#595)", () => {
    const columns = [0, 1, 2].map((j) => Array.from({ length: CASES }, (_, i) => (i % 3 === j ? 1 : 0)));
    const factors = columns[0] ?? [];
    const wideWeights = Array.from({ length: CASES }, (_, i) => (i % 2 === 0 ? WIDE_WEIGHT : 1 / WIDE_WEIGHT));
    assert.ok(isExactAffordable({ columns, factors, refitted: true, weights: factors.map(() => 1) }, CASES));
    assert.ok(!isExactAffordable({ columns, factors, refitted: true, weights: wideWeights }, CASES));
  });
});

describe("quotients and refitted residuals (#525)", () => {
  it("rounds every quotient correctly, whatever the whole numbers' lengths", () => {
    assert.equal(plainValue(scaledQuotient(18380676203954106n, 9341768962596727n, 0)), MEASURED_QUOTIENT);
    const next = streamFrom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const numerator = randomWhole(next, next() * LONGEST_QUOTIENT_BITS);
      const denominator = randomWhole(next, next() * LONGEST_QUOTIENT_BITS);
      const power = Math.floor((next() - 0.5) * WIDE_POWERS);
      const found = scaledQuotient(numerator, denominator, power);
      assert.ok(isCorrectlyRounded(found, numerator, denominator, power), `${numerator} / ${denominator} · 2^${power}`);
    });
  });

  it("refits a response's residuals exactly: orthogonal to every column, and none where it lies in their span", () => {
    const next = streamFrom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const size = 1 + Math.floor(next() * LARGEST_SIZE);
      const design = Array.from({ length: size }, () => randomColumn(next, size + 3));
      const exact = exactDesign(design.map(wholeColumn));
      assert.ok(exact !== null);
      const refitted = refittedResiduals(exact, randomColumn(next, size + 3));
      exact.columns.forEach((column) =>
        assert.equal(
          column.integers.reduce((sum, value, i) => sum + value * (refitted.integers[i] ?? 0n), 0n),
          0n,
        ),
      );
      const inSpan = design[size - 1]?.map((value) => 2 * value) ?? [];
      assert.ok(refittedResiduals(exact, inSpan).integers.every((value) => value === 0n));
    });
  });

  it("refits with weights exactly: residuals orthogonal to every column times the weights, unit weights as none (#595)", () => {
    const next = streamFrom(SEED);
    const fitted = Array.from({ length: CASES }).filter(() => {
      const size = 1 + Math.floor(next() * LARGEST_SIZE);
      const columns = Array.from({ length: size }, () => wholeColumn(randomColumn(next, size + 3)));
      const weights = wholeColumn(randomColumn(next, size + 3).map(Math.abs)).integers;
      const ys = randomColumn(next, size + 3);
      const weighted = exactDesign(columns, weights);
      if (weighted === null || weights.every((weight) => weight === weights[0])) return false;
      const residuals = refittedResiduals(weighted, ys).integers;
      columns.forEach(({ integers }) =>
        assert.equal(
          integers.reduce((sum, value, i) => sum + value * (weights[i] ?? 0n) * (residuals[i] ?? 0n), 0n),
          0n,
        ),
      );
      const units = exactDesign(
        columns,
        weights.map(() => 1n),
      );
      assert.deepEqual(units && refittedResiduals(units, ys), refittedResiduals(exactDesign(columns) ?? weighted, ys));
      return true;
    });
    assert.ok(fitted.length > CASES / 2);
  });
});

describe("score rows summed exactly (#525)", () => {
  it("sums each window of up to L + 1 rows as the rows themselves summed, for random rows and every L", () => {
    const next = streamFrom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const count = 1 + Math.floor(next() * 12);
      const span = 1 + Math.floor(next() * 5);
      const column = Array.from({ length: count }, () => Math.round((next() - 0.5) * 1000));
      const windows = windowSums(asSums(column), span, 1).rows;
      assert.equal(windows.length, count + span - 1);
      windows.forEach((window, end) => {
        const expected = column.slice(Math.max(0, end - span + 1), end + 1).reduce((sum, value) => sum + value, 0);
        assert.equal(Number(window[0] ?? 0n), expected, `window ending ${end} of ${span}`);
      });
    });
  });

  it("sums the rows within each group", () => {
    assert.deepEqual(groupSums(asSums([5, -5, 7, 1]), [0, 0, 1, 1], 2, 1).rows, [[0n], [8n]]);
  });
});

describe("the Gram matrix of score rows and the Wald block's rounding test (#525)", () => {
  it("forms the Gram matrix from shifted doubles, and from exact pieces where a sum would underflow", () => {
    const rows = [
      [plain(1), plain(2)],
      [plain(3), plain(-4)],
    ];
    assert.deepEqual(weightedGram(rows, [1, 1], 2, 1), [
      [10, -10],
      [-10, 20],
    ]);
    const huge = [[{ mantissa: 1, exponent: 600 }], [{ mantissa: -1, exponent: 600 }]];
    assert.equal(weightedGram(huge, [1, 1], 1, 2 ** -200)[0]?.[0], 2 ** 1001);
    const tiny = { mantissa: 1, exponent: -500 };
    const cancelling = [
      [plain(1e200), plain(1e200)],
      [plain(-1e200), plain(1e200)],
      [tiny, tiny],
    ];
    assert.equal(weightedGram(cancelling, [1, 1, 1], 2, 1)[0]?.[1], 2 ** -1000);
  });

  it("shifts each coordinate by its own power of two, so coordinates far apart in scale keep their products", () => {
    const next = streamFrom(SEED);
    const rows = Array.from({ length: CASES }, () => FAR_POWERS.map((power) => ({ mantissa: next() - 0.5, exponent: power })));
    const weights = rows.map(() => next() + 1);
    const gram = weightedGram(rows, weights, FAR_POWERS.length, 1);
    FAR_POWERS.forEach((left, j) =>
      FAR_POWERS.forEach((right, l) => {
        const exact = rows.reduce((sum, row, i) => sum + (weights[i] ?? 0) * (row[j]?.mantissa ?? 0) * (row[l]?.mantissa ?? 0), 0) * 2 ** (left + right);
        assert.ok(Math.abs((gram?.[j]?.[l] ?? Number.NaN) - exact) <= RELATIVE_SUM_ROUNDING * Math.abs(exact), `${j}, ${l}`);
      }),
    );
  });
});

describe("the Gram matrix's budget of rows summed from exact pieces (#595)", () => {
  it("charges each entry summed from exact pieces its rows, and sums one the budget cannot pay with Dot2's accuracy (#595)", () => {
    const scaled = (value: number): ScaledNumber => ({ mantissa: value, exponent: 0 });
    const padded = (rows: ScaledNumber[][], count: number): ScaledNumber[][] =>
      Array.from({ length: count }, (_, i) => rows[i] ?? rows[0]?.map(() => scaled(0)) ?? []);
    const [big = 0, middle = 0, small = 0] = CARRIED_SCORES;
    const unsharedFirst = [
      [big, big],
      [middle, middle],
      [small, small],
      [big, -big],
      [middle, -middle],
      [2 ** -PAST_SHARED_SPAN, 0],
    ].map((row) => row.map(scaled));
    const half = PIECES_ROW_BUDGET / 2;
    const crossOf = (count: number): number | undefined => weightedGram(padded(unsharedFirst, count), unitWeights(count), 2, 1)[0]?.[1];
    assert.deepEqual([crossOf(half), crossOf(half + 1)], [CARRIED_REMAINDER, 0]);
    const underflowingFirst = [big, middle, small, big, middle, 2 ** -PAST_SHARED_SPAN].map((value) => [scaled(2 ** -UNDERFLOWING_POWER), scaled(value)]);
    const signs = [1, 1, 1, -1, -1, 1];
    const third = Math.floor(PIECES_ROW_BUDGET / 3);
    const lastOf = (count: number): number | undefined => {
      const weights = Array.from({ length: count }, (_, i) => signs[i] ?? 1);
      return weightedGram(padded(underflowingFirst, count), weights, 2, 1)[1]?.[1];
    };
    assert.deepEqual([lastOf(third), lastOf(third + 1)], [CARRIED_REMAINDER, 2 ** (-2 * PAST_SHARED_SPAN)]);
  });

  it("rounds an entry the budget cannot pay once, as one it can, at the subnormal and normal boundaries (#595)", () => {
    const padded = (rows: ScaledNumber[][], count: number): ScaledNumber[][] =>
      Array.from({ length: count }, (_, i) => rows[i] ?? rows[0]?.map(() => ({ mantissa: 0, exponent: 0 })) ?? []);
    const scaledRow = (values: readonly number[]): ScaledNumber[] => values.map((value) => ({ mantissa: value, exponent: 0 }));
    const subnormalCross = [scaledRow([2 ** 300, 1]), scaledRow([2 ** 300, -1]), scaledRow([1.5 * 2 ** -774, 1])];
    const half = PIECES_ROW_BUDGET / 2;
    [half, half + 1].forEach((count) => {
      assert.equal(weightedGram(padded(subnormalCross, count), unitWeights(count), 2, 1)[0]?.[1], 1.5 * 2 ** -774, `cross, ${count} rows`);
    });
    const belowNormal = NEAR_NORMAL_SCORES.map((value) => scaledRow([value * NEAR_NORMAL_UNIT]));
    [PIECES_ROW_BUDGET, PIECES_ROW_BUDGET + 1].forEach((count) => {
      assert.equal(weightedGram(padded(belowNormal, count), unitWeights(count), 1, 1)[0]?.[0], NEAR_NORMAL_SQUARES, `square, ${count} rows`);
    });
  });
});
