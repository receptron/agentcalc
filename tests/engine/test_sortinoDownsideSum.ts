// SORTINO over one large shortfall beside many small ones, whose squares a plain sum drops so that the answer
// depended on the order (#333). The pins are mpmath's, from tests/tools/generate_sortino_downside_sum_reference.py.
// The generated property prints its seed; rerun one with SORTINO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { downsideMeanSquare } from "../../src/engine/functions/downside-mean-square-math.ts";
import { sortinoRatio } from "../../src/engine/functions/risk-metrics-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// The engine rounds its mean, root, √periods and quotient on the way, so a ratio can sit a couple of units from mpmath's.
const RELATIVE_UNITS = 2;
const TRIALS = 300;
const MAX_LENGTH = 3000;
const SCALE_EXPONENTS = [0, 7, 20, 34, 52, 60, 200, -200];
const GENERATED = 8;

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

describe("the compensated mean square beside values a sum cannot carry", () => {
  it("keeps the plain sum's ∞ and NaN, where compensation would turn ∞ into NaN", () => {
    assert.equal(downsideMeanSquare([1, -Infinity, -1]), Infinity);
    assert.equal(downsideMeanSquare([-1e200, -1e200]), Infinity);
    assert.ok(Number.isNaN(downsideMeanSquare([1, Number.NaN, -1])));
  });

  it("keeps SORTINO's errors in main's order", () => {
    assert.equal(sortinoRatio([1, 2], 0, 1), DIV_ZERO_ERROR);
    assert.equal(sortinoRatio([1, -1], 0, 0), NUM_ERROR);
    assert.equal(sortinoRatio([1, 2], 0, 0), NUM_ERROR);
    assert.equal(sortinoRatio([1, -Infinity], 0, 1), NUM_ERROR);
  });
});
