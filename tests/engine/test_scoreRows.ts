// The parts a sandwich covariance's middle is built from: exact scores from the design's whole numbers and refitted
// residuals, correctly rounded quotients, exact group and window sums, the Gram matrix with each coordinate's power of
// two carried apart, and the rounding test a Wald block must pass.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { columnBits, exactDesign, isExactAffordable, refittedResiduals, scaledQuotient, wholeColumn } from "../../src/engine/functions/exact-scores-math.ts";
import {
  floatingGroupSums,
  floatingWindowSums,
  groupSums,
  isSingularToRounding,
  weightedGram,
  windowSums,
} from "../../src/engine/functions/score-rows-math.ts";
import { exactSum } from "../../src/engine/functions/exact-residual-math.ts";
import { plainValue } from "../../src/engine/functions/scaledNumber.ts";
import { bitLength, dyadicOf } from "../../src/engine/functions/dyadic-sum-math.ts";

const SEED = 525;
const CASES = 300;
const MODULUS = 2 ** 31;
const MULTIPLIER = 1103515245;
const INCREMENT = 12345;
const LARGEST_SIZE = 4;
const WIDE_COLUMNS = 60;
const WIDE_POWERS = 2000;
const LONGEST_QUOTIENT_BITS = 3000;
// Beside a term this large a plain sum drops 1 and small terms; an exact one keeps them.
const CANCELLING_LARGE = 2 ** 80;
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

  it("reads a small design exactly, and leaves a wide one with long mantissas to doubles", () => {
    const dummies = [0, 1, 2].map((j) => Array.from({ length: CASES }, (_, i) => (i % 3 === j ? 1 : 0)));
    assert.ok(isExactAffordable({ columns: dummies, factors: dummies[0] ?? [], refitted: true }, CASES));
    const wide = Array.from({ length: WIDE_COLUMNS }, (_, j) => Array.from({ length: CASES }, (_, i) => Math.sin(i * (j + 1) + j)));
    assert.ok(!isExactAffordable({ columns: wide, factors: wide[0] ?? [], refitted: false }, CASES));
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
    assert.deepEqual(floatingGroupSums([[CANCELLING_LARGE], [1], [-CANCELLING_LARGE], [2]], [0, 0, 0, 1], 2, 1), [[1], [2]]);
  });

  it("sums doubles' windows exactly, each rounded once, however their terms cancel", () => {
    const next = streamFrom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const count = 1 + Math.floor(next() * 12);
      const span = 1 + Math.floor(next() * 5);
      const rows = randomColumn(next, count).map((value) => [value * (next() < 0.5 ? CANCELLING_LARGE : 1)]);
      floatingWindowSums(rows, span, 1).forEach((window, end) => {
        assert.equal(window[0], exactSum(rows.slice(Math.max(0, end - span + 1), end + 1).map((row) => row[0] ?? 0)), `window ending ${end} of ${span}`);
      });
    });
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
        assert.ok(Math.abs((gram[j]?.[l] ?? 0) - exact) <= RELATIVE_SUM_ROUNDING * Math.abs(exact), `${j}, ${l}`);
      }),
    );
  });
});

describe("rank and rounding of the Gram matrix (#525)", () => {
  it("gives parallel score rows a Gram matrix of rank one to rounding, however many rows there are", () => {
    const direction = [10, -3];
    const next = streamFrom(SEED);
    const rows = Array.from({ length: CASES }, () => {
      const size = next() * 2 - 1;
      return direction.map((value) => plain(value * size));
    });
    assert.ok(
      isSingularToRounding(
        weightedGram(
          rows,
          rows.map(() => next() + 1),
          2,
          1,
        ),
      ),
    );
  });

  it("calls a block singular where a pivot is within rounding of its variance, and not where it is not", () => {
    const u = [1 / 3, 7 / 11];
    assert.equal(isSingularToRounding(u.map((a) => u.map((b) => 2 * a * b))), true);
    [[[0]], [[-1]], [[Number.POSITIVE_INFINITY]]].forEach((block) => assert.equal(isSingularToRounding(block), true));
    assert.equal(isSingularToRounding([]), false);
    [
      [
        [2, 1],
        [1, 2],
      ],
      [
        [1, 1 - 2 ** -20],
        [1 - 2 ** -20, 1],
      ],
    ].forEach((block) => assert.equal(isSingularToRounding(block), false));
  });
});
