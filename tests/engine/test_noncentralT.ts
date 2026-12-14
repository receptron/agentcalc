// The noncentral t CDF (noncentral-t-math.ts), new to the engine for POWER.TTEST. Checked against
// scipy's nctdtr and, for large noncentralities, mpmath (fixtures/noncentral-t-reference.json, from
// tests/tools/generate_noncentral_t_reference.py) and against what it must be: the central t at no
// noncentrality, the mirror F(t; ν, δ) = 1 − F(−t; ν, −δ), rising in t and falling in δ. Generated
// cases print their seed; rerun one with NONCENTRAL_T_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom } from "./seededRandom.ts";
import { noncentralTCdf } from "../../src/engine/functions/noncentral-t-math.ts";
import { normalCdf, studentCdf } from "../../src/engine/functions/distribution-math.ts";

// scipy's nctdtr is itself good to about this, absolute (Boost's noncentral t).
const ABSOLUTE_TOLERANCE = 1e-13;

const isCase = (value: unknown): value is [number, number, number, number] =>
  Array.isArray(value) && value.length === 4 && value.every((entry) => typeof entry === "number");

describe("the noncentral t CDF against scipy's nctdtr and mpmath", () => {
  referenceCases("noncentral-t-reference.json", isCase).forEach(([t, df, delta, expected]) => {
    it(`F(${t}; ${df}, ${delta})`, () => {
      const actual = noncentralTCdf(t, df, delta);
      assert.ok(Math.abs(actual - expected) <= ABSOLUTE_TOLERANCE, `${actual} vs ${expected}`);
    });
  });
});

describe("the noncentral t CDF at its edges", () => {
  it("is the normal's Φ(−δ) at t = 0, and 0 and 1 far out", () => {
    assert.equal(noncentralTCdf(0, 5, 1.5), normalCdf(-1.5));
    assert.equal(noncentralTCdf(0, 5, 0), 0.5);
    assert.ok(noncentralTCdf(1e300, 5, 2) >= 1 - ABSOLUTE_TOLERANCE);
    assert.ok(noncentralTCdf(-1e300, 5, 2) <= ABSOLUTE_TOLERANCE);
    assert.equal(noncentralTCdf(-1e300, 5, 2) >= 0, true);
  });
});

const SEED = Number(process.env["NONCENTRAL_T_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 200;
const LARGEST_DF = 2000;
const LARGEST_DELTA = 12;
const SPREAD = 8;

describe(`the noncentral t CDF over generated arguments (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const draws = Array.from({ length: GENERATED }, () => ({
    t: (random() - 0.5) * 2 * SPREAD,
    df: 0.5 + random() * LARGEST_DF * random(),
    delta: (random() - 0.5) * 2 * LARGEST_DELTA,
  }));

  it("is the central t at no noncentrality", () =>
    draws.forEach(({ t, df }) => assert.ok(Math.abs(noncentralTCdf(t, df, 0) - studentCdf(t, df)) <= ABSOLUTE_TOLERANCE, `${t} ${df}`)));

  it("mirrors: F(t; ν, δ) = 1 − F(−t; ν, −δ)", () =>
    draws.forEach(({ t, df, delta }) =>
      assert.ok(Math.abs(noncentralTCdf(t, df, delta) - (1 - noncentralTCdf(-t, df, -delta))) <= ABSOLUTE_TOLERANCE, `${t} ${df} ${delta}`),
    ));

  it("rises with t and falls with δ, within 0 and 1", () =>
    draws.forEach(({ t, df, delta }) => {
      const at = noncentralTCdf(t, df, delta);
      assert.ok(at >= 0 && at <= 1);
      assert.ok(noncentralTCdf(t + 1, df, delta) >= at - ABSOLUTE_TOLERANCE, `${t} ${df} ${delta}`);
      assert.ok(noncentralTCdf(t, df, delta + 1) <= at + ABSOLUTE_TOLERANCE, `${t} ${df} ${delta}`);
    }));
});
