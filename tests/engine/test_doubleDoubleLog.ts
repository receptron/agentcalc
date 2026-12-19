// ddExp and ddLog against constants known to a pair's digits, and against each other.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ddAdd, ddMultiply, ddNegate, ddOf, type DoubleDouble } from "../../src/engine/functions/double-double-math.ts";
import { ddExp, ddLog, ddTimesPowerOfTwo, LN2_PAIR } from "../../src/engine/functions/double-double-log-math.ts";
import { forTrials } from "./seededRandom.ts";

// e and ln 10 to a pair's digits (Hida, Li and Bailey's QD library constants).
const E_PAIR: DoubleDouble = { hi: 2.718281828459045, lo: 1.4456468917292502e-16 };
const LN10_PAIR: DoubleDouble = { hi: 2.302585092994046, lo: -2.1707562233822494e-16 };
// A few units of a pair's last digit, relative: what the reduction, the squarings and the Newton step leave.
const PAIR_AGREEMENT = 2 ** -98;
const EXP_DOMAIN = 340;
const LARGEST_BINADE = 480;
const baseSeed = Number(process.env["DD_LOG_SEED"] ?? 306);

// Near x = 0, e^x's relative error becomes ln's absolute error, so the round trip is held to an absolute floor of 1.
const roundTripGap = (found: DoubleDouble, x: number): number => {
  const gap = ddAdd(found, ddNegate(ddOf(x)));
  return Math.abs(gap.hi + gap.lo) / Math.max(1, Math.abs(x));
};

const relativeGap = (found: DoubleDouble, expected: DoubleDouble): number => {
  const gap = ddAdd(found, ddNegate(expected));
  return Math.abs(gap.hi + gap.lo) / Math.abs(expected.hi);
};

describe("ddExp", () => {
  it("is 1 at 0 and e at 1, and e^x·e^−x is 1", () => {
    assert.deepEqual(ddExp(0), { hi: 1, lo: 0 });
    assert.ok(relativeGap(ddExp(1), E_PAIR) <= PAIR_AGREEMENT);
    forTrials(baseSeed, 200, (random) => {
      const x = (2 * random() - 1) * EXP_DOMAIN;
      assert.ok(relativeGap(ddMultiply(ddExp(x), ddExp(-x)), ddOf(1)) <= PAIR_AGREEMENT, `seed ${baseSeed}: ${x}`);
    });
  });

  it("is not finite for a NaN or infinite argument", () => {
    [Number.NaN, Number.POSITIVE_INFINITY].forEach((x) => assert.ok(!Number.isFinite(ddExp(x).hi), String(x)));
  });
});

describe("ddLog", () => {
  it("is 0 at 1, ln 2 at 2 and ln 10 at 10", () => {
    assert.deepEqual(ddLog(ddOf(1)), { hi: 0, lo: 0 });
    assert.ok(relativeGap(ddLog(ddOf(2)), LN2_PAIR) <= PAIR_AGREEMENT);
    assert.ok(relativeGap(ddLog(ddOf(10)), LN10_PAIR) <= PAIR_AGREEMENT);
  });

  it("undoes ddExp, and turns a power of two into its ln 2s", () => {
    forTrials(baseSeed, 200, (random) => {
      const x = (2 * random() - 1) * EXP_DOMAIN;
      assert.ok(roundTripGap(ddLog(ddExp(x)), x) <= PAIR_AGREEMENT, `seed ${baseSeed}: ${x}`);
      const k = Math.round((2 * random() - 1) * LARGEST_BINADE);
      if (k !== 0) assert.ok(relativeGap(ddLog(ddTimesPowerOfTwo(ddOf(1), k)), ddMultiply(ddOf(k), LN2_PAIR)) <= PAIR_AGREEMENT, `seed ${baseSeed}: 2^${k}`);
    });
  });

  it("is not finite at 0, and NaN below it", () => {
    assert.ok(!Number.isFinite(ddLog(ddOf(0)).hi));
    assert.ok(Number.isNaN(ddLog(ddOf(-1)).hi));
  });
});
