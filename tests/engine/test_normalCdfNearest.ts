// The standard normal CDF summed from Φ's series in double-double for |z| ≤ 4.5, against
// fixtures/normal-cdf-nearest-reference.json (tests/tools/generate_normal_cdf_nearest_reference.py):
//   - normalCdf lands on the double nearest Φ(z) at every generated z within the reach whose Φ lies outside the band of
//     halfway the sum's error can reach, and on one of the two beside Φ inside it; the grid, then z hunted near halfway
//   - the series stops at the first term count the tail bound allows, on either side of 0
//   - beyond the reach the gamma tail is kept: the nearest double at the sampled points of the upper tail, main's
//     answers in the lower one
//   - NORM.S.DIST, NORM.DIST and NORMSDIST at #321's arguments
//   - the quantile, which steps on normalCdf below 1e-5, lands on the nearest double there away from halfway
//   - truncnorm on intervals so narrow that the two Φ round alike: pdf, cdf, sf and ppf from the midpoint mass, taken
//     only where its true error is within a quarter unit, with its derived bound above that error
//   - ±0, ±Infinity and NaN

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalCdf, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { midpointMassError, narrowLogMass } from "../../src/engine/functions/narrow-normal-mass-math.ts";
import { seriesTermCount } from "../../src/engine/functions/normal-cdf-series-math.ts";
import { truncnorm } from "../../src/engine/functions/truncnorm-family.ts";
import { fixtureList, numberField, textField } from "./fixtureFields.ts";
import { valuesOf } from "./formulaColumns.ts";

// Halley steps on a Φ rounded to the nearest double leave z this share of a unit from the root, an observed scale.
const HALFWAY_MARGIN = 1 / 32;
// A term ratio this close to 1 in log2, or |w| this close to a whole number, is within the doubles' rounding of the cut.
const TERM_SLACK = 1e-9;
// The narrow log-density's terms are each below 64 in size and round to 2^-53 of themselves: e^(error) stays below this.
const TRUNCNORM_RELATIVE = 2 ** -44;
// A quarter of a unit of the mass: where the midpoint form is taken its own error must stay below this.
const QUARTER_UNIT = 2 ** -55;

interface CdfCase {
  z: number;
  cdf: number;
}

interface BandedCase extends CdfCase {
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
    fromHalfway: numberField(value, "fromHalfway"),
    band: numberField(value, "band"),
  }));
const formulaCases = listOf("formula").map((value) => ({ formula: textField(value, "formula"), cdf: numberField(value, "cdf") }));
const quantileCases = listOf("quantile").map((value) => ({
  p: numberField(value, "p"),
  z: numberField(value, "z"),
  fromHalfway: numberField(value, "fromHalfway"),
}));
const termCases = listOf("terms").map((value) => ({ z: numberField(value, "z"), terms: numberField(value, "terms"), slack: numberField(value, "slack") }));
const truncnormCases = listOf("truncnorm").map((value) => {
  const read = (field: string): number => numberField(value, field);
  return { a: read("a"), b: read("b"), y: read("y"), q: read("q"), pdf: read("pdf"), cdf: read("cdf"), sf: read("sf"), ppf: read("ppf") };
});

const midpointCases = listOf("midpoint").map((value) => ({ a: numberField(value, "a"), b: numberField(value, "b"), error: numberField(value, "error") }));

const neighboursOf = (x: number): number[] => [x, nextAfter(x, -Infinity), nextAfter(x, Infinity)];
const assertNearest = ({ z, cdf }: CdfCase): void => assert.ok(Object.is(normalCdf(z), cdf), `z=${z}: ${normalCdf(z)} vs ${cdf}`);
/** The nearest double outside the band of halfway, and one of the two beside Φ inside it. */
const assertWithinBand = ({ z, cdf, fromHalfway, band }: BandedCase): void => {
  const answer = normalCdf(z);
  assert.ok(fromHalfway > band ? Object.is(answer, cdf) : neighboursOf(cdf).includes(answer), `z=${z}: ${answer} vs ${cdf}`);
};
const assertRelative = (actual: number, expected: number, label: string): void =>
  assert.ok(expected === 0 ? actual === 0 : Math.abs(actual - expected) <= TRUNCNORM_RELATIVE * expected, `${label}: ${actual} vs ${expected}`);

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
  it("lands on the rounded quantile away from halfway, and on a neighbour of it everywhere", () => {
    quantileCases.forEach(({ p, z, fromHalfway }) => {
      const answer = normalQuantile(p);
      assert.ok(fromHalfway < HALFWAY_MARGIN ? neighboursOf(z).includes(answer) : Object.is(answer, z), `p=${p}: ${answer} vs ${z}`);
    });
  });
});

describe("truncnorm on an interval whose two Φ round alike", () => {
  it("takes pdf, cdf and sf from the midpoint mass, within the log-density's own rounding", () => {
    truncnormCases.forEach(({ a, b, y, pdf, cdf, sf }) => {
      assertRelative(Math.exp(truncnorm.logDensity(y, [a, b])), pdf, `pdf at ${y} on [${a}, ${b}]`);
      assertRelative(truncnorm.cdf(y, [a, b]), cdf, `cdf at ${y} on [${a}, ${b}]`);
      assertRelative(truncnorm.sf(y, [a, b]), sf, `sf at ${y} on [${a}, ${b}]`);
    });
  });

  it("answers its quantile as a + q·(b − a), on the rounded quantile or beside it", () => {
    truncnormCases.forEach(({ a, b, q, ppf }) => assert.ok(neighboursOf(ppf).includes(truncnorm.ppf(q, [a, b])), `q=${q} on [${a}, ${b}]`));
  });

  it("takes the midpoint mass only where its true error is within a quarter unit, and bounds that error everywhere", () => {
    const taken = midpointCases.filter(({ a, b }) => narrowLogMass(a, b) !== undefined);
    assert.ok(taken.length > 0 && taken.length < midpointCases.length, `${taken.length} of ${midpointCases.length} taken`);
    taken.forEach(({ a, b, error }) => assert.ok(error <= QUARTER_UNIT, `[${a}, ${b}]: ${error}`));
    midpointCases.forEach(({ a, b, error }) => assert.ok(midpointMassError(a + (b - a) / 2, (b - a) / 2) >= error, `bound at [${a}, ${b}]`));
  });

  it("answers DIST's pdf at #332's interval, where it was #NUM!", () => {
    const [review] = truncnormCases;
    assert.ok(review !== undefined);
    const [answer] = valuesOf([`=DIST("truncnorm",${review.y},{${review.a},${review.b}},"pdf")`]);
    assert.ok(typeof answer === "number", `DIST: ${String(answer)}`);
    assertRelative(answer, review.pdf, "DIST pdf");
  });
});
