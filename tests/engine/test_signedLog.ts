// Signed-log arithmetic: products and sums whose terms lie past double range while the result does not.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fromSignedLog, signedLogSum, signedLogTimes, toSignedLog, ZERO_LOG } from "../../src/engine/functions/signed-log-math.ts";
import { forTrials } from "./seededRandom.ts";

const ROUNDING = 1e-13;
const SIGNED_LOG_SEED = Number(process.env["SIGNED_LOG_SEED"] ?? Date.now() % 1_000_000);
const relativelyClose = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= ROUNDING * Math.abs(expected);

describe("signed logs", () => {
  it("round-trip a number, and keep zero as zero, never −0", () => {
    [1, -1, 2.5, -1e-300, 1e300, 5e-324].forEach((value) => assert.ok(relativelyClose(fromSignedLog(toSignedLog(value)), value), String(value)));
    assert.deepEqual(toSignedLog(0), ZERO_LOG);
    assert.ok(Object.is(fromSignedLog(toSignedLog(-0)), 0));
    assert.ok(Object.is(fromSignedLog({ sign: -1, log: -1e4 }), 0));
  });

  it("multiply and add past double range to a result within it", () => {
    const huge = signedLogTimes(toSignedLog(1e200), toSignedLog(1e200));
    assert.ok(relativelyClose(fromSignedLog(signedLogTimes(huge, toSignedLog(1e-300))), 1e100));
    assert.ok(relativelyClose(fromSignedLog(signedLogTimes(signedLogSum([huge, huge, signedLogTimes(huge, toSignedLog(-1))]), toSignedLog(1e-300))), 1e100));
    assert.equal(fromSignedLog(signedLogSum([huge, signedLogTimes(huge, toSignedLog(-1))])), 0);
    assert.equal(fromSignedLog(huge), Number.POSITIVE_INFINITY);
  });

  it("answer zero for an empty or all-zero sum and a product with zero", () => {
    assert.deepEqual(signedLogSum([]), ZERO_LOG);
    assert.deepEqual(signedLogSum([ZERO_LOG, toSignedLog(0)]), ZERO_LOG);
    assert.deepEqual(signedLogTimes(ZERO_LOG, toSignedLog(Number.POSITIVE_INFINITY)), ZERO_LOG);
  });

  it("carry NaN and infinite terms through to a non-finite answer", () => {
    assert.ok(Number.isNaN(fromSignedLog(signedLogSum([toSignedLog(Number.POSITIVE_INFINITY), toSignedLog(1)]))));
    assert.ok(Number.isNaN(fromSignedLog(signedLogSum([toSignedLog(Number.NaN)]))));
  });

  it(`agree with plain arithmetic within range (seed ${SIGNED_LOG_SEED})`, () => {
    forTrials(SIGNED_LOG_SEED, 500, (random) => {
      const values = Array.from({ length: 1 + Math.floor(random() * 5) }, () => (random() * 2 - 1) * 10 ** Math.floor(random() * 20 - 10));
      const factor = (random() * 2 - 1) * 10 ** Math.floor(random() * 20 - 10);
      const plain = values.reduce((total, value) => total + value, 0) * factor;
      const viaLogs = fromSignedLog(signedLogTimes(signedLogSum(values.map(toSignedLog)), toSignedLog(factor)));
      const largestTerm = Math.max(...values.map(Math.abs)) * Math.abs(factor);
      assert.ok(Math.abs(viaLogs - plain) <= ROUNDING * 10 * largestTerm, `seed ${SIGNED_LOG_SEED}: ${JSON.stringify({ values, factor })}`);
    });
  });
});
