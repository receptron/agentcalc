// exactProduct and exactResidual against exact rational arithmetic in BigInt, the doubles read bit for bit. Generated
// cases print their seed; rerun one with EXACT_RESIDUAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, type Random } from "./seededRandom.ts";
import { exactDot, exactProduct, exactResidual, exactSum, squaredNormChange } from "../../src/engine/functions/exact-residual-math.ts";

const SEED = Number(process.env["EXACT_RESIDUAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
const EXPONENT_BIAS = 1075;
const SUBNORMAL_EXPONENT = -1074;
// Bits kept when an exact sum is turned back into a double: well past a double's 53, so the rounding is the last one.
const KEPT_BITS = 64;
// The residual is rounded once, and the exact value once more on its way back to a double.
const RELATIVE_SLACK = 2 * Number.EPSILON;

interface Exact {
  mantissa: bigint;
  exponent: number;
}

/** A finite double as mantissa·2^exponent, exactly. */
function exactOf(value: number): Exact {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> MANTISSA_BITS) & EXPONENT_MASK);
  const fraction = bits & ((1n << MANTISSA_BITS) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << MANTISSA_BITS);
  const signed = bits >> 63n === 1n ? -mantissa : mantissa;
  return { mantissa: signed, exponent: biased === 0 ? SUBNORMAL_EXPONENT : biased - EXPONENT_BIAS };
}

const times = (left: Exact, right: Exact): Exact => ({ mantissa: left.mantissa * right.mantissa, exponent: left.exponent + right.exponent });

function sum(terms: Exact[]): Exact {
  const lowest = terms.reduce((least, term) => Math.min(least, term.exponent), 0);
  const total = terms.reduce((acc, term) => acc + (term.mantissa << BigInt(term.exponent - lowest)), 0n);
  return { mantissa: total, exponent: lowest };
}

/** The double nearest an exact value, to within one rounding. */
function doubleOf({ mantissa, exponent }: Exact): number {
  const extra = Math.max(0, (mantissa < 0n ? -mantissa : mantissa).toString(2).length - KEPT_BITS);
  const kept = Number(mantissa >> BigInt(extra));
  const shift = exponent + extra;
  const half = Math.trunc(shift / 2);
  return kept * 2 ** half * 2 ** (shift - half);
}

const exactRow = (row: number[], y: number, x: number[]): Exact => sum([exactOf(y), ...row.map((entry, at) => times(exactOf(-entry), exactOf(x[at] ?? 0)))]);

/** A double of random sign, mantissa and exponent within ±spread. */
const anyDouble = (random: Random, spread: number): number => (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * spread);

describe(`exactProduct (seed ${SEED})`, () => {
  it("splits u·v into a rounded product and its exact error", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [u, v] = [anyDouble(random, 400), anyDouble(random, 400)];
      const [product, error] = exactProduct(u, v);
      assert.equal(product, u * v, `seed ${SEED}`);
      const exactError = sum([times(exactOf(u), exactOf(v)), exactOf(-product), exactOf(-error)]);
      assert.equal(exactError.mantissa, 0n, `seed ${SEED} ${u}·${v}`);
    }));

  it("keeps operands near the top of the number range from overflowing the split", () => {
    const [product, error] = exactProduct(1e300, 1e-10);
    assert.equal(product, 1e290);
    assert.ok(Number.isFinite(error));
    assert.equal(sum([times(exactOf(1e300), exactOf(1e-10)), exactOf(-product), exactOf(-error)]).mantissa, 0n);
  });

  it("answers a zero, an infinite or a NaN product with no error", () => {
    assert.deepEqual(exactProduct(0, 5), [0, 0]);
    assert.deepEqual(exactProduct(1e200, 1e200), [Infinity, 0]);
    assert.deepEqual(exactProduct(Infinity, 2), [Infinity, 0]);
    const [nan, none] = exactProduct(Number.NaN, 2);
    assert.ok(Number.isNaN(nan) && none === 0);
  });
});

describe(`exactResidual (seed ${SEED})`, () => {
  it("matches exact arithmetic to the rounding of the residual, however the terms cancel", () =>
    forTrials(SEED, TRIALS, (random) => {
      const columns = 1 + Math.floor(random() * 6);
      // Exponents to ±500 put products from 2^-1000 to 2^1000 in one row, near both ends of the number range.
      const row = Array.from({ length: columns }, () => anyDouble(random, 500));
      const x = Array.from({ length: columns }, () => anyDouble(random, 500));
      // y nearly A·x, so the residual is what is left after heavy cancellation.
      const y = row.reduce((acc, entry, at) => acc + entry * (x[at] ?? 0), 0) * (1 + (random() - 0.5) * 2 ** -40);
      const [got] = exactResidual([row], [y], x);
      const exact = doubleOf(exactRow(row, y, x));
      const slack = RELATIVE_SLACK * Math.abs(exact);
      assert.ok(Math.abs((got ?? Number.NaN) - exact) <= slack, `seed ${SEED}: ${String(got)} vs ${exact}`);
    }));

  it("keeps the small term of a sum that cancels, as a plain sum does not", () => {
    assert.equal(exactSum([1e20, 1, -1e20]), 1);
    assert.equal(exactSum([1e60, 1e30, 1, -1e30, -1e60]), 1);
    assert.equal(exactSum([1e308, 9e307, -9e307, -1e308, 2]), 2);
    assert.deepEqual(exactResidual([[1, 1, -1]], [2], [1e20, 1, 1e20]), [1]);
    assert.deepEqual(exactResidual([[1e-16]], [1], [1e16]), [doubleOf(exactRow([1e-16], 1, [1e16]))]);
  });

  it("sums without a shift unless the sum overflows, keeping a term near the smallest number", () => {
    assert.equal(exactSum([9e307, -9e307, 1e-318]), 1e-318);
  });

  it("answers y for no columns, an empty sum as 0, and an overflowing term as not finite", () => {
    assert.deepEqual(exactResidual([[]], [3], []), [3]);
    assert.equal(exactSum([]), 0);
    assert.ok(!Number.isFinite(exactResidual([[1e200]], [0], [1e200])[0] ?? 0));
  });
});

describe(`exactDot and squaredNormChange (seed ${SEED})`, () => {
  it("rounds a dot product once, against exact arithmetic", () =>
    forTrials(SEED, TRIALS, (random) => {
      const length = 1 + Math.floor(random() * 6);
      const [u, v] = [0, 1].map(() => Array.from({ length }, () => anyDouble(random, 200)));
      const exact = doubleOf(sum((u ?? []).map((entry, at) => times(exactOf(entry), exactOf(v?.[at] ?? 0)))));
      assert.ok(Math.abs(exactDot(u ?? [], v ?? []) - exact) <= RELATIVE_SLACK * Math.abs(exact), `seed ${SEED}`);
    }));

  it("gives the exact sign of a change in the squared norm", () =>
    forTrials(SEED, TRIALS, (random) => {
      const length = 1 + Math.floor(random() * 5);
      const before = Array.from({ length }, () => anyDouble(random, 300));
      const after = before.map((value) => (random() < 0.5 ? value : value * (1 + (random() - 0.5) * 2 ** -50)));
      const squares = (values: number[]): Exact => sum(values.map((value) => times(exactOf(value), exactOf(value))));
      const change = sum([squares(after), { ...squares(before), mantissa: -squares(before).mantissa }]).mantissa;
      const expected = change > 0n ? 1 : change < 0n ? -1 : 0;
      assert.equal(squaredNormChange(before, after), expected, `seed ${SEED}`);
    }));

  it("sees a change hidden by rounding the norms, and one beside a far larger unchanged entry", () => {
    assert.equal(squaredNormChange([1e9, 1], [1e9, 0]), -1);
    assert.equal(squaredNormChange([1e-100, 1e300], [0, 1e300]), -1);
    assert.equal(squaredNormChange([1e-200], [0]), -1);
    assert.equal(squaredNormChange([3, 4], [4, 3]), 0);
    assert.equal(squaredNormChange([], []), 0);
  });
});
