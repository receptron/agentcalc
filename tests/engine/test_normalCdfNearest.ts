// The standard normal CDF summed from Φ's series in double-double for |z| ≤ 4.5, against
// fixtures/normal-cdf-nearest-reference.json (tests/tools/generate_normal_cdf_nearest_reference.py):
//   - normalCdf lands on the double nearest Φ(z) at every generated z within the reach whose Φ lies outside the band of
//     halfway the sum's error can reach, and on one of the two beside Φ inside it; the grid, then z hunted near halfway
//   - the series stops at the first term count the tail bound allows, on either side of 0
//   - beyond the reach the gamma tail is kept: the nearest double at the sampled points of the upper tail, main's
//     answers in the lower one
//   - NORM.S.DIST, NORM.DIST and NORMSDIST at #321's arguments
//   - the quantile, which steps on normalCdf below 1e-5, lands on the nearest double there away from halfway
//   - ±0, ±Infinity and NaN

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalCdf, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { seriesTermCount } from "../../src/engine/functions/normal-cdf-series-math.ts";
import { fixtureList, numberField, textField } from "./fixtureFields.ts";
import { valuesOf } from "./formulaColumns.ts";

// Halley steps on a Φ rounded to the nearest double leave z this share of a unit from the root, an observed scale.
const HALFWAY_MARGIN = 1 / 32;
// A term ratio this close to 1 in log2, or |w| this close to a whole number, is within the doubles' rounding of the cut.
const TERM_SLACK = 1e-9;

interface CdfCase {
  z: number;
  cdf: number;
}

interface BandedCase extends CdfCase {
  bracket: number;
  fromHalfway: number;
  band: number;
}

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/normal-cdf-nearest-reference.json", import.meta.url), "utf8"));
const listOf = (key: string): unknown[] => fixtureList(fixture, key);
const cdfCasesOf = (key: string): CdfCase[] => listOf(key).map((value) => ({ z: numberField(value, "z"), cdf: numberField(value, "cdf") }));
const bandedCasesOf = (key: string): BandedCase[] =>
  listOf(key).map((value) => ({
    z: numberField(value, "z"),
    cdf: numberField(value, "cdf"),
    bracket: numberField(value, "bracket"),
    fromHalfway: numberField(value, "fromHalfway"),
    band: numberField(value, "band"),
  }));
const formulaCases = listOf("formula").map((value) => ({ formula: textField(value, "formula"), cdf: numberField(value, "cdf") }));
const quantileCases = listOf("quantile").map((value) => ({
  p: numberField(value, "p"),
  z: numberField(value, "z"),
  bracket: numberField(value, "bracket"),
  fromHalfway: numberField(value, "fromHalfway"),
}));
const termCases = listOf("terms").map((value) => ({ z: numberField(value, "z"), terms: numberField(value, "terms"), slack: numberField(value, "slack") }));

const assertNearest = ({ z, cdf }: CdfCase): void => assert.ok(Object.is(normalCdf(z), cdf), `z=${z}: ${normalCdf(z)} vs ${cdf}`);
/** The nearest double outside the band of halfway, and one of the two that bracket Φ inside it. */
const assertWithinBand = ({ z, cdf, bracket, fromHalfway, band }: BandedCase): void => {
  const answer = normalCdf(z);
  assert.ok(fromHalfway > band ? Object.is(answer, cdf) : [cdf, bracket].includes(answer), `z=${z}: ${answer} vs ${cdf}`);
};
describe("the normal CDF within the series' reach", () => {
  it("lands on the rounded 60-digit Φ at every generated z, or beside it within the band of halfway", () => {
    bandedCasesOf("cdf").forEach(assertWithinBand);
  });

  it("does the same where Φ lies near halfway, some inside the band", () => {
    const hard = bandedCasesOf("hard");
    assert.ok(hard.some(({ fromHalfway, band }) => fromHalfway <= band));
    hard.forEach(assertWithinBand);
  });

  it("stops the series at the first term count the tail bound allows, on either side of 0", () => {
    termCases.forEach(({ z, terms, slack }) => {
      const count = seriesTermCount(z);
      assert.ok(slack > TERM_SLACK ? count === terms : Math.abs(count - terms) <= 1, `z=${z}: ${count} vs ${terms}`);
    });
  });

  it("answers NORM.S.DIST, NORM.DIST and NORMSDIST at #321's arguments as the rounded Φ", () => {
    const answers = valuesOf(formulaCases.map(({ formula }) => formula));
    formulaCases.forEach(({ formula, cdf }, index) => assert.equal(answers[index], cdf, formula));
  });
});

// Engine snapshots, not references: main's answers from the gamma tail, kept beyond the reach. Some are off the
// nearest double (at −38.4 Φ rounds to 6.4e-323); they must not move.
const LOWER_TAIL_SNAPSHOTS: [number, number][] = [
  [-4.500000000000001, 0.0000033976731247300467],
  [-5, 2.8665157187919444e-7],
  [-6, 9.86587645037697e-10],
  [-8.3, 5.2055697448902453e-17],
  [-10, 7.619853024160498e-24],
  [-20, 2.7536241186061884e-89],
  [-30, 4.906713927148227e-198],
  [-37.5, 4.605353009582184e-308],
  [-38, 2.88542835e-316],
  [-38.4, 7e-323],
  [-38.48, 0],
  [-40, 0],
];

describe("the normal CDF beyond the series' reach", () => {
  it("lands on the rounded Φ at the sampled points of the upper tail", () => {
    cdfCasesOf("upper").forEach(assertNearest);
  });

  it("keeps main's answers in the lower tail, the subnormal ones included, bit for bit", () => {
    LOWER_TAIL_SNAPSHOTS.forEach(([z, cdf]) => assertNearest({ z, cdf }));
  });

  it("answers ½ at ±0, 0 and 1 at ∓Infinity, and NaN at NaN", () => {
    assert.ok(Object.is(normalCdf(0), 0.5) && Object.is(normalCdf(-0), 0.5));
    assert.ok(Object.is(normalCdf(-Infinity), 0) && Object.is(normalCdf(Infinity), 1));
    assert.ok(Number.isNaN(normalCdf(Number.NaN)));
  });
});

describe("the normal quantile where it steps on normalCdf", () => {
  it("lands on the rounded quantile away from halfway, and on one of the two that bracket it near halfway", () => {
    quantileCases.forEach(({ p, z, bracket, fromHalfway }) => {
      const answer = normalQuantile(p);
      assert.ok(fromHalfway < HALFWAY_MARGIN ? [z, bracket].includes(answer) : Object.is(answer, z), `p=${p}: ${answer} vs ${z}`);
    });
  });
});
