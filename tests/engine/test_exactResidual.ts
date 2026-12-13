// exactProduct and exactResidual against exact rational arithmetic in BigInt, the doubles read bit for bit. Generated
// cases print their seed; rerun one with EXACT_RESIDUAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, type Random } from "./seededRandom.ts";
import { compensatedSum, exactProduct, exactResidual } from "../../src/engine/functions/exact-residual-math.ts";

const SEED = Number(process.env["EXACT_RESIDUAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
const EXPONENT_BIAS = 1075;
const SUBNORMAL_EXPONENT = -1074;
// Bits kept when an exact sum is turned back into a double: well past a double's 53, so the rounding is the last one.
const KEPT_BITS = 64;
// The documented error: a few ε of the residual, plus terms' sizes times ε².
const RELATIVE_SLACK = 4 * Number.EPSILON;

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
  it("matches exact arithmetic to a few ε of the residual, however the terms cancel", () =>
    forTrials(SEED, TRIALS, (random) => {
      const columns = 1 + Math.floor(random() * 6);
      const row = Array.from({ length: columns }, () => anyDouble(random, 60));
      const x = Array.from({ length: columns }, () => anyDouble(random, 60));
      // y nearly A·x, so the residual is what is left after heavy cancellation.
      const y = row.reduce((acc, entry, at) => acc + entry * (x[at] ?? 0), 0) * (1 + (random() - 0.5) * 2 ** -40);
      const [got] = exactResidual([row], [y], x);
      const exact = doubleOf(exactRow(row, y, x));
      const sizes = row.reduce((acc, entry, at) => acc + Math.abs(entry * (x[at] ?? 0)), Math.abs(y));
      const slack = RELATIVE_SLACK * Math.abs(exact) + columns * Number.EPSILON * Number.EPSILON * sizes;
      assert.ok(Math.abs((got ?? Number.NaN) - exact) <= slack, `seed ${SEED}: ${String(got)} vs ${exact}`);
    }));

  it("keeps the small term of a sum that cancels, as a plain sum does not", () => {
    assert.equal(compensatedSum([1e20, 1, -1e20]), 1);
    assert.deepEqual(exactResidual([[1, 1, -1]], [2], [1e20, 1, 1e20]), [1]);
    assert.deepEqual(exactResidual([[1e-16]], [1], [1e16]), [doubleOf(exactRow([1e-16], 1, [1e16]))]);
  });

  it("answers y for no columns, an empty sum as 0, and an overflowing term as not finite", () => {
    assert.deepEqual(exactResidual([[]], [3], []), [3]);
    assert.equal(compensatedSum([]), 0);
    assert.ok(!Number.isFinite(exactResidual([[1e200]], [0], [1e200])[0] ?? 0));
  });
});
