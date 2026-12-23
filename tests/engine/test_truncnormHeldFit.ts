// truncnorm with loc held at or past an end of the data (truncnorm-held-fit-math.ts): the scale solved in one
// dimension against mpmath's peak at 600 bits (tests/tools/generate_truncnorm_held_reference.py), and DIST.FIT
// answering it wherever the cut its doubles form keeps the peak's loglik.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heldTruncnormPeak } from "../../src/engine/functions/truncnorm-held-fit-math.ts";
import { SHAPED_FITTERS } from "../../src/engine/functions/shaped-fits.ts";
import { hasFiniteTruncnormPeak } from "../../src/engine/functions/truncnorm-fit-limit-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";

interface Reference {
  values: number[];
  loc: number;
  scale: number | null;
  loglik: number | null;
}

const REFERENCE: readonly Reference[] = JSON.parse(readFileSync(new URL("./fixtures/truncnorm-held-reference.json", import.meta.url), "utf8"));
/** The scale's error allowed: a root found by bisection to the last bit of log κ, its moments by quadrature. */
const SCALE_SHARE = 1e-12;
/** The loglik's error allowed, per value and on its size. */
const LOGLIK_SHARE = 1e-12;
const ISSUE = [0, 1, 1, 1.5, 1.5, 2, 2, 3];

const near = (got: number, want: number, share: number, size = Math.abs(want)): boolean => Math.abs(got - want) <= share * size;
const label = ({ values, loc }: Reference): string => `${values.join(",")} at ${loc}`;

describe("heldTruncnormPeak against mpmath", () => {
  it("finds every reference peak's scale and loglik, and no peak where the reference has none", () => {
    REFERENCE.forEach((reference) => {
      const peak = heldTruncnormPeak(reference.values, reference.loc);
      if (reference.scale === null || reference.loglik === null) return assert.equal(peak, null, label(reference));
      assert.ok(peak !== null, label(reference));
      assert.ok(near(peak.scale, reference.scale, SCALE_SHARE), `${label(reference)}: ${peak.scale}`);
      assert.ok(near(peak.loglik, reference.loglik, LOGLIK_SHARE, Math.abs(reference.loglik) + reference.values.length), `${label(reference)}: ${peak.loglik}`);
    });
  });

  it("agrees with the existence rule on every reference sample", () => {
    REFERENCE.forEach((reference) => assert.equal(hasFiniteTruncnormPeak(reference.values, reference.loc), reference.scale !== null, label(reference)));
  });

  it("covers peaks far past the data's scale and steep ones inside it", () => {
    const ratios = REFERENCE.flatMap(({ values, scale }) => (scale === null ? [] : [scale / (Math.max(...values) - Math.min(...values))]));
    assert.ok(ratios.some((ratio) => ratio > 1e12) && ratios.some((ratio) => ratio < 1));
  });

  it("answers no peak for equal values, non-finite data, a loc inside the data, or units past the doubles", () => {
    [
      { values: [1, 1, 1], loc: 5 },
      { values: [0, Number.NaN, 1], loc: 5 },
      { values: [0, Number.POSITIVE_INFINITY], loc: -5 },
      { values: [0, 1, 1, 3], loc: 2 },
      { values: [0, 1, 1, 3], loc: Number.NaN },
      { values: [0, 1e-300, 1e-300, 2e-300], loc: 1.7e308 },
    ].forEach(({ values, loc }) => assert.equal(heldTruncnormPeak(values, loc), null, `${values.join(",")} at ${loc}`));
  });

  it("mirrors: negated data and loc have the same scale", () => {
    REFERENCE.forEach(({ values, loc }) => {
      const [peak, mirror] = [
        heldTruncnormPeak(values, loc),
        heldTruncnormPeak(
          values.map((x) => -x),
          -loc,
        ),
      ];
      assert.equal(mirror === null, peak === null);
      if (peak !== null && mirror !== null) assert.ok(near(mirror.scale, peak.scale, SCALE_SHARE));
    });
  });
});

describe("DIST.FIT's truncnorm with loc held at or past an end of the data", () => {
  it("answers the peak wherever its doubles hold the cut, far past where the climb stopped", () => {
    [1e7, 3e9 + 3].forEach((loc) => {
      const reference = REFERENCE.find((entry) => entry.loc === loc && entry.values.length === ISSUE.length);
      const fit = spilledBeside(
        `=DIST.FIT(A1:A8,"truncnorm",${loc})`,
        ISSUE.map((x) => [x]),
      );
      const scale = fit.find((row) => row[0] === "scale")?.[1];
      assert.ok(reference?.scale && typeof scale === "number" && near(scale, reference.scale, SCALE_SHARE), JSON.stringify(fit));
    });
  });

  it("answers #NUM! where the cut its doubles form loses the peak's loglik, as at #441's 2E14", () => {
    [
      { values: ISSUE, loc: 2e14 },
      { values: ISSUE, loc: -2e14 },
      { values: [0, ...Array.from({ length: 18 }, () => 5e-7), 1], loc: -4402000000 },
    ].forEach(({ values, loc }) => {
      assert.ok(heldTruncnormPeak(values, loc) !== null);
      assert.equal(SHAPED_FITTERS.truncnorm(values, loc), null, `${loc}`);
    });
  });

  it("answers #485's sample at a loc just past its near end's old reach", () => {
    const fit = SHAPED_FITTERS.truncnorm([0, 0, 0.3, 1], -999999.5);
    const reference = REFERENCE.find((entry) => entry.loc === -999999.5);
    assert.ok(fit !== null && reference?.scale && near(fit.scale, reference.scale, SCALE_SHARE), JSON.stringify(fit));
    assert.equal(fit.loc, -999999.5);
  });
});
