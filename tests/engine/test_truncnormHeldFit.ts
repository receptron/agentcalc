// truncnorm with loc held at or past an end of the data (truncnorm-held-fit-math.ts): the scale solved in one
// dimension against mpmath's peak at 600 bits (tests/tools/generate_truncnorm_held_reference.py), and DIST.FIT
// answering it wherever the cut its doubles form keeps the peak's loglik.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heldTruncnormPeak, type HeldPeak } from "../../src/engine/functions/truncnorm-held-fit-math.ts";
import { SHAPED_FITTERS } from "../../src/engine/functions/shaped-fits.ts";
import { spilledBeside } from "./formulaAnswers.ts";

interface Listed {
  values?: number[];
  runs?: [number, number][];
  loc: number;
  scale: number | null;
  loglik: number | null;
}

interface Reference extends Listed {
  values: number[];
}

const expanded = ({ values, runs = [], ...rest }: Listed): Reference => ({
  ...rest,
  values: values ?? runs.flatMap(([value, count]) => Array.from({ length: count }, () => value)),
});

const LISTED: readonly Listed[] = JSON.parse(readFileSync(new URL("./fixtures/truncnorm-held-reference.json", import.meta.url), "utf8"));
const REFERENCE = LISTED.map(expanded);
/** The scale's error allowed: a root found by bisection to the last bit of log κ, its moments by quadrature. */
const SCALE_SHARE = 1e-14;
/** The loglik's error allowed, per value and on its size. */
const LOGLIK_SHARE = 1e-12;
const ISSUE = [0, 1, 1, 1.5, 1.5, 2, 2, 3];

const near = (got: number, want: number, share: number, size = Math.abs(want)): boolean => Math.abs(got - want) <= share * size;
const userLoglik = ({ scaledLoglik, unit }: HeldPeak, count: number): number => scaledLoglik + count * Math.log(unit);
const rangeOf = (values: number[]): number =>
  values.reduce((most, x) => Math.max(most, x), -Infinity) - values.reduce((least, x) => Math.min(least, x), Infinity);
const label = ({ values, loc }: Reference): string => `${values.length > 20 ? `${values.length} values` : values.join(",")} at ${loc}`;
const referenceAt = (values: number[], loc: number): Reference | undefined =>
  REFERENCE.find((entry) => Object.is(entry.loc, loc) && entry.values.length === values.length && entry.values.every((x, at) => x === values[at]));

describe("heldTruncnormPeak against mpmath", () => {
  it("finds every reference peak's scale and loglik, and no peak where the reference has none", () => {
    REFERENCE.forEach((reference) => {
      const peak = heldTruncnormPeak(reference.values, reference.loc);
      if (reference.scale === null || reference.loglik === null) return assert.equal(peak, null, label(reference));
      assert.ok(peak !== null, label(reference));
      assert.ok(near(peak.scale, reference.scale, SCALE_SHARE), `${label(reference)}: ${peak.scale}`);
      const loglik = userLoglik(peak, reference.values.length);
      assert.ok(near(loglik, reference.loglik, LOGLIK_SHARE, Math.abs(reference.loglik) + reference.values.length), `${label(reference)}: ${loglik}`);
    });
  });

  it("covers peaks far past the data's scale and steep ones inside it", () => {
    const ratios = REFERENCE.flatMap(({ values, scale }) => (scale === null ? [] : [scale / rangeOf(values)]));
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
    [1e4, 1e7].forEach((loc) => {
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
      { values: ISSUE, loc: 3e9 + 3 },
      { values: ISSUE, loc: 2e14 },
      { values: ISSUE, loc: -2e14 },
      { values: [0, ...Array.from({ length: 18 }, () => 5e-7), 1], loc: -4402000000 },
    ].forEach(({ values, loc }) => {
      assert.ok(heldTruncnormPeak(values, loc) !== null);
      assert.equal(SHAPED_FITTERS.truncnorm(values, loc), null, `${loc}`);
    });
  });

  it("answers the reference peak wherever it fits, and fits a hair past an end and on data nearly uniform", () => {
    const fits = REFERENCE.flatMap((reference) => {
      const fit = SHAPED_FITTERS.truncnorm(reference.values, reference.loc);
      if (fit === null) return [];
      assert.ok(reference.scale !== null && near(fit.scale, reference.scale, SCALE_SHARE), `${label(reference)}: ${fit.scale}`);
      return [reference];
    });
    [-1e-14, -1e-16, 1e-14, 0].forEach((loc) =>
      assert.ok(
        fits.some((reference) => Object.is(reference.loc, loc)),
        `${loc}`,
      ),
    );
  });

  it("answers #485's sample at a loc just past its near end's old reach", () => {
    const fit = SHAPED_FITTERS.truncnorm([0, 0, 0.3, 1], -999999.5);
    const reference = REFERENCE.find((entry) => entry.loc === -999999.5);
    assert.ok(fit !== null && reference?.scale && near(fit.scale, reference.scale, SCALE_SHARE), JSON.stringify(fit));
    assert.equal(fit.loc, -999999.5);
  });

  it("holds loc at either end of the data, -0 kept as given", () => {
    [-0, 0, 3].forEach((loc) => {
      const [fit, reference] = [SHAPED_FITTERS.truncnorm(ISSUE, loc), referenceAt(ISSUE, loc === 3 ? 3 : 0)];
      assert.ok(fit !== null && reference?.scale && near(fit.scale, reference.scale, SCALE_SHARE), `${loc}: ${JSON.stringify(fit)}`);
      assert.ok(Object.is(fit.loc, loc));
    });
  });
});

describe("DIST.FIT's truncnorm with a held loc across units and gaps", () => {
  it("decides alike in units powers of two apart where the cut is near the edge of keeping the peak", () => {
    const halfRoot = 1.414213562373095 / 2;
    [
      ...[30000225.99169445, 99999988.06437664, 99999989.56437664].map((loc) => ({ values: ISSUE, loc })),
      { values: [0, ...Array.from({ length: 6 }, () => halfRoot), 2 * halfRoot], loc: 1112800025.328 },
    ].forEach(({ values, loc }) => {
      const fit = SHAPED_FITTERS.truncnorm(values, loc);
      [2, 2 ** 400, 2 ** -400].forEach((unit) => {
        const scaled = SHAPED_FITTERS.truncnorm(
          values.map((x) => x * unit),
          loc * unit,
        );
        assert.equal(scaled === null, fit === null, `${loc} in units of ${unit}`);
        if (fit && scaled) assert.equal(scaled.scale, fit.scale * unit);
      });
    });
  });

  it("answers the near-uniform scale for a tiny gap, past the root of the largest double's reciprocal", () => {
    [1, -1].forEach((sign) => {
      // Near the uniform limit κ is 15g/(4w³): the uniform slope gw/3 over the limiting variance of d², 4w⁴/45.
      [
        { values: [0, 0, sign], gap: 1e-280, width: 1 },
        { values: [0, 0, 0, 0, 0, 0, 0.33, 0.33, 0.33].map((x) => sign * x), gap: 1e-29, width: 0.33 },
      ].forEach(({ values, gap, width }) => {
        const fit = SHAPED_FITTERS.truncnorm(values, -sign * gap);
        assert.ok(fit !== null && near(fit.scale, Math.sqrt((2 * width ** 3) / (15 * gap)), SCALE_SHARE * 100), `${gap}: ${JSON.stringify(fit)}`);
      });
    });
  });
});

describe("DIST.FIT's truncnorm refusals with a held loc", () => {
  it("answers #NUM! at 2E10, where the cut misses the peak's loglik by more than a billionth per value", () => {
    assert.ok(heldTruncnormPeak(ISSUE, 2e10) !== null);
    assert.equal(SHAPED_FITTERS.truncnorm(ISSUE, 2e10), null);
  });

  it("answers #NUM! where the data's spread overflows, as the standardising refuses it", () => {
    assert.equal(SHAPED_FITTERS.truncnorm([0, 0, 0, 2e154], 0), null);
    assert.equal(SHAPED_FITTERS.truncnorm([-1.7e308, 1.7e308], 1.7e308), null);
  });

  it("answers no peak for data whose mean square is exactly the uniform's, however the pairs of doubles round", () => {
    [1, -1].forEach((sign) => {
      const values = [0, 0, 0, 0, 0, 0, 0.33, 0.33, 0.33].map((x) => sign * x);
      assert.equal(heldTruncnormPeak(values, 0), null);
      assert.equal(SHAPED_FITTERS.truncnorm(values, 0), null);
    });
  });

  it("decides an exactly uniform long sample with storage that does not grow with it", () => {
    const values = Array.from({ length: 60000 }, (_, at) => (at % 3 === 0 ? 0.33 : 0));
    assert.equal(heldTruncnormPeak(values, 0), null);
  });

  it("takes a sample too long to spread into a call", () => {
    const values = [...Array.from({ length: 200000 }, () => 0), 1];
    assert.doesNotThrow(() => SHAPED_FITTERS.truncnorm(values, 0));
    assert.doesNotThrow(() => heldTruncnormPeak(values, 2));
  });
});

describe("DIST.FIT's truncnorm held at or past an end: what the solve admits", () => {
  it("answers #NUM! where the slope at the uniform limit is below 2^-960 in the solver's units", () => {
    const tiny = 2 ** -1070;
    [1, -1].forEach((sign) => {
      [1e-309, 1e-323, Number.MIN_VALUE].forEach((gap) => assert.equal(SHAPED_FITTERS.truncnorm([0, 0, sign], -sign * gap), null, `${gap}`));
      assert.equal(
        SHAPED_FITTERS.truncnorm(
          [-0.5, 0.5, 0, 0, 0, -tiny].map((x) => sign * x),
          -sign * 0.5,
        ),
        null,
      );
    });
  });

  it("answers #NUM! where the data or loc would round in the solver's units", () => {
    const [w, t] = [2 ** 400, 2 ** -677];
    [1, -1].forEach((sign) => {
      assert.equal(SHAPED_FITTERS.truncnorm([0, 0, 0, sign * 1e100], -sign * 1e-250), null);
      assert.equal(SHAPED_FITTERS.truncnorm([0, 0, sign * 1e100], -sign * 1e-250), null);
      assert.equal(
        SHAPED_FITTERS.truncnorm(
          [-w / 2, w / 2, -5 * t, -5 * t, -5 * t, 15 * t].map((x) => sign * x),
          -sign * 2.5 * w,
        ),
        null,
      );
    });
  });

  it("answers a gap far below the width where the slope stays clear of the subnormals, as at the end itself", () => {
    [1, -1].forEach((sign) => {
      const values = [0, 0, 0, sign * 1.5];
      const [atEnd, past] = [SHAPED_FITTERS.truncnorm(values, 0), SHAPED_FITTERS.truncnorm(values, -sign * 1.25 * 2 ** -960)];
      assert.ok(atEnd !== null && past !== null && near(past.scale, atEnd.scale, SCALE_SHARE), JSON.stringify([atEnd, past]));
    });
  });
});

describe("DIST.FIT's truncnorm held at or past an end: the solve's floors", () => {
  it("answers #NUM! where the peak's κ in the solver's units is below 2^-960, a slope above the floor notwithstanding", () => {
    const [h, t] = [0.7648780203421324, 7.290861668832613e-304];
    [1, -1].forEach((sign) => {
      assert.equal(
        SHAPED_FITTERS.truncnorm(
          [-h, h, 0, 0, 0, t].map((x) => sign * x),
          sign * 2 ** 52,
        ),
        null,
      );
      const hair = [-0.5, 0.5, 0, 0, 0, 2.060819518985082e-289].map((x) => sign * x);
      assert.equal(SHAPED_FITTERS.truncnorm(hair, sign * 2), null, "a root just below 2^-960");
    });
  });

  it("answers at a slope of exactly 2^-960 in the solver's units: a floor, not a strict bound", () => {
    [1, -1].forEach((sign) => {
      [
        [1, 3],
        [1.5, 2],
      ].forEach(([width, gaps]) => {
        assert.notEqual(SHAPED_FITTERS.truncnorm([0, 0, sign * width], -sign * gaps * 2 ** -960), null, `${width}`);
      });
    });
  });

  it("answers #NUM! where the data's variance rounds to zero, before the solve, as the standardising refuses it", () => {
    const narrow = 2 ** -540;
    [1, -1].forEach((sign) => {
      assert.equal(SHAPED_FITTERS.truncnorm([0, 0, 0, sign * narrow], 0), null);
      assert.notEqual(SHAPED_FITTERS.truncnorm([0, 0, 0, sign], 0), null);
    });
  });
});
