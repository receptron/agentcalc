// The standard normal CDF summed from Φ's series in double-double for |z| ≤ 4.5, against
// fixtures/normal-cdf-nearest-reference.json (tests/tools/generate_normal_cdf_nearest_reference.py):
//   - normalCdf lands on the double nearest Φ(z) at every generated z within the reach whose Φ lies outside the band of
//     halfway the sum's error can reach, and on one of the two beside Φ inside it; the grid, then z hunted near halfway
//   - the series stops at the first term count the tail bound allows, on either side of 0
//   - beyond the reach the gamma tail is kept: the nearest double at the sampled points of the upper tail, main's
//     answers in the lower one
//   - NORM.S.DIST, NORM.DIST and NORMSDIST at #321's arguments
//   - the quantile, which steps on normalCdf below 1e-5, lands on the nearest double there away from halfway
//   - truncnorm on intervals so narrow that the two Φ round alike, few units or far apart in units, across 0 or not:
//     log pdf, cdf and sf against mpmath, cdf + sf against 1, the ppf within its contract, ulp(x*) + (b − a)·E(q); the
//     midpoint form taken only where its true error is within a quarter unit, with its derived bound above that error
//   - truncnorm on wide intervals, where a sub-interval [a, y] or [y, b] crosses that criterion: the CDF never falls and
//     the SF never rises as y steps over the doubles about it
//   - ±0, ±Infinity and NaN

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalCdf, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { midpointMassError, narrowNormal } from "../../src/engine/functions/narrow-normal-math.ts";
import { seriesTermCount } from "../../src/engine/functions/normal-cdf-series-math.ts";
import { truncnorm } from "../../src/engine/functions/truncnorm-family.ts";
import { fixtureList, numberField, textField } from "./fixtureFields.ts";
import { valuesOf } from "./formulaColumns.ts";

// Halley steps on a Φ rounded to the nearest double leave z this share of a unit from the root, an observed scale.
const HALFWAY_MARGIN = 1 / 32;
// A term ratio this close to 1 in log2, or |w| this close to a whole number, is within the doubles' rounding of the cut.
const TERM_SLACK = 1e-9;
// The narrow log-density is −log(b − a), under 745 and rounded to 2^-53 of itself, less a product under the tilt.
const LOG_PDF_ABSOLUTE = 2 ** -42;
// The quantile's TwoSum cascades leave a share of the terms' sizes this small, against a, b far from 0.
const SUM_SHARE = 2 ** -140;
// The scaled form's dropped terms are under 2^-52 of the CDF, its arithmetic a few roundings of 2^-53.
const TAIL_RELATIVE = 2 ** -50;
// A quarter of a unit of the mass: where the midpoint form is taken its own error must stay below this.
const QUARTER_UNIT = 2 ** -55;
// Doubles walked about each switch y, half below: wide enough to cover the engine's rounding of the criterion there.
const SWITCH_WALK = 128;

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
const truncnormCases = listOf("truncnorm").map((value) => {
  const read = (field: string): number => numberField(value, field);
  return { a: read("a"), b: read("b"), y: read("y"), q: read("q"), logPdf: read("logPdf"), cdf: read("cdf"), sf: read("sf"), ppf: read("ppf") };
});

const switchCases = listOf("switch").map((value) => ({ a: numberField(value, "a"), b: numberField(value, "b"), y: numberField(value, "y") }));
const midpointCases = listOf("midpoint").map((value) => ({ a: numberField(value, "a"), b: numberField(value, "b"), error: numberField(value, "error") }));

const unitOf = (x: number): number => nextAfter(Math.abs(x), Infinity) - Math.abs(x);

/** The `count` doubles below y, y and the `count` above it, ascending. */
function doublesAbout(y: number, count: number): number[] {
  const start = Array.from({ length: count }).reduce<number>((x) => nextAfter(x, -Infinity), y);
  const walk = [start];
  Array.from({ length: 2 * count }).forEach(() => walk.push(nextAfter(walk[walk.length - 1] ?? start, Infinity)));
  return walk;
}

/** The first index where the values step against `sign` (1 rising, −1 falling); −1 where none does. */
const firstReversal = (values: readonly number[], sign: number): number =>
  values.findIndex((value, index) => index > 0 && sign * (value - (values[index - 1] ?? value)) < 0);

const assertNearest = ({ z, cdf }: CdfCase): void => assert.ok(Object.is(normalCdf(z), cdf), `z=${z}: ${normalCdf(z)} vs ${cdf}`);
/** The nearest double outside the band of halfway, and one of the two that bracket Φ inside it. */
const assertWithinBand = ({ z, cdf, bracket, fromHalfway, band }: BandedCase): void => {
  const answer = normalCdf(z);
  assert.ok(fromHalfway > band ? Object.is(answer, cdf) : [cdf, bracket].includes(answer), `z=${z}: ${answer} vs ${cdf}`);
};
const assertRelative = (actual: number, expected: number, label: string): void =>
  assert.ok(expected === 0 ? actual === 0 : Math.abs(actual - expected) <= TAIL_RELATIVE * expected, `${label}: ${actual} vs ${expected}`);
/** The quantile contract's share of b − a at q: (c²/4 + d/6)·|1 − 2q| + 2U²e^U + 2^-52·|c|·q(1 − q), c = mh, d = h²/2,
 *  U = |c| + d. */
const quantileShare = (a: number, b: number, q: number): number => {
  const half = (b - a) / 2;
  const tilt = Math.abs((a + half) * half);
  const reach = tilt + (half * half) / 2;
  const curvature = ((tilt * tilt) / 4 + (half * half) / 12) * Math.abs(1 - 2 * q);
  return curvature + 2 * reach * reach * Math.exp(reach) + 2 ** -52 * tilt * q * (1 - q);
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

describe("truncnorm on an interval whose two Φ round alike", () => {
  it("takes the log pdf within its own rounding, and cdf and sf from the scaled form, summing to 1", () => {
    truncnormCases.forEach(({ a, b, y, logPdf, cdf, sf }) => {
      const where = `at ${y} on [${a}, ${b}]`;
      assert.ok(Math.abs(truncnorm.logDensity(y, [a, b]) - logPdf) <= LOG_PDF_ABSOLUTE, `log pdf ${where}`);
      const [lower, upper] = [truncnorm.cdf(y, [a, b]), truncnorm.sf(y, [a, b])];
      assertRelative(lower, cdf, `cdf ${where}`);
      assertRelative(upper, sf, `sf ${where}`);
      assert.ok(Math.abs(lower + upper - 1) <= TAIL_RELATIVE, `cdf + sf ${where}`);
    });
  });

  it("answers its quantile within a unit of the exact one plus (b − a)·E(q), across 0 and near either end too", () => {
    truncnormCases.forEach(({ a, b, q, ppf }) => {
      const answer = truncnorm.ppf(q, [a, b]);
      const allowed = unitOf(ppf) + (b - a) * quantileShare(a, b, q) + SUM_SHARE * (Math.abs(a) + Math.abs(b));
      assert.ok(Math.abs(answer - ppf) <= allowed, `q=${q} on [${a}, ${b}]: ${answer} vs ${ppf}`);
    });
  });

  it("answers ½ for both tails at the middle of two subnormals, and #332's quantiles across 0", () => {
    const formulas = [
      '=DIST("truncnorm",5E-324,{0,1E-323},"cdf")',
      '=DIST("truncnorm",5E-324,{0,1E-323},"sf")',
      '=DIST("truncnorm",0.500000000000001,{-1E-8,1E-8},"ppf")',
      '=DIST("truncnorm",1-2^-53,{-1E-30,1.11022302462516E-46},"ppf")',
      '=DIST("truncnorm",2^-53,{-1.11022302462516E-46,1E-30},"ppf")',
      '=DIST("truncnorm",0.500000000000001,{-1.31E-309,1.31E-309},"ppf")',
    ];
    const expected = [0.5, 0.5, 1.9984014443252817e-23, 3.182717349922948e-61, -3.182717349922948e-61, 5e-324];
    assert.deepEqual(valuesOf(formulas), expected);
  });

  it("answers the far tail's pdf without subtracting two logs near −500000", () => {
    const [answer] = valuesOf(['=DIST("truncnorm",1000,{1000,1000.00000000001},"pdf")']);
    const far = truncnormCases.find(({ a, b }) => a === 1000 && b === 1000.00000000001);
    assert.ok(typeof answer === "number" && far !== undefined);
    assert.ok(Math.abs(Math.log(answer) - far.logPdf) <= LOG_PDF_ABSOLUTE, `far pdf: ${answer}`);
  });

  it("takes the midpoint mass only where its true error is within a quarter unit, and bounds that error everywhere", () => {
    const taken = midpointCases.filter(({ a, b }) => narrowNormal(a, b) !== undefined);
    assert.ok(taken.length > 0 && taken.length < midpointCases.length, `${taken.length} of ${midpointCases.length} taken`);
    taken.forEach(({ a, b, error }) => assert.ok(error <= QUARTER_UNIT, `[${a}, ${b}]: ${error}`));
    midpointCases.forEach(({ a, b, error }) => assert.ok(midpointMassError(a + (b - a) / 2, (b - a) / 2) >= error, `bound at [${a}, ${b}]`));
  });

  it("answers DIST's pdf at #332's interval, where it was #NUM!", () => {
    const [review] = truncnormCases;
    assert.ok(review !== undefined);
    const [answer] = valuesOf([`=DIST("truncnorm",${review.y},{${review.a},${review.b}},"pdf")`]);
    assert.ok(typeof answer === "number", `DIST: ${String(answer)}`);
    assert.ok(Math.abs(Math.log(answer) - review.logPdf) <= LOG_PDF_ABSOLUTE, `DIST pdf: ${answer}`);
  });
});

describe("truncnorm on a wide interval where a sub-interval crosses the midpoint criterion", () => {
  it("never lowers the CDF nor raises the SF as y steps over the doubles about the crossing", () => {
    assert.ok(switchCases.length > 0);
    switchCases.forEach(({ a, b, y }) => {
      const walk = doublesAbout(y, SWITCH_WALK / 2);
      const cdfAt = firstReversal(
        walk.map((x) => truncnorm.cdf(x, [a, b])),
        1,
      );
      const sfAt = firstReversal(
        walk.map((x) => truncnorm.sf(x, [a, b])),
        -1,
      );
      assert.equal(cdfAt, -1, `cdf falls on [${a}, ${b}] at ${walk[cdfAt]}`);
      assert.equal(sfAt, -1, `sf rises on [${a}, ${b}] at ${walk[sfAt]}`);
    });
  });

  it("answers DIST's truncnorm cdf in order at #332's fifth-review arguments, and its mirror's sf", () => {
    const [cdfBelow, cdfAbove, sfBelow, sfAbove] = valuesOf([
      '=DIST("truncnorm",2.68095682795178E-8,{1E-9,5E-8},"cdf")',
      '=DIST("truncnorm",2.68095682795179E-8,{1E-9,5E-8},"cdf")',
      '=DIST("truncnorm",-2.68095682795179E-8,{-5E-8,-1E-9},"sf")',
      '=DIST("truncnorm",-2.68095682795178E-8,{-5E-8,-1E-9},"sf")',
    ]);
    assert.ok(typeof cdfBelow === "number" && typeof cdfAbove === "number", `cdf: ${String(cdfBelow)}, ${String(cdfAbove)}`);
    assert.ok(typeof sfBelow === "number" && typeof sfAbove === "number", `sf: ${String(sfBelow)}, ${String(sfAbove)}`);
    assert.ok(cdfAbove >= cdfBelow, `cdf ${cdfBelow} then ${cdfAbove}`);
    assert.ok(sfAbove <= sfBelow, `sf ${sfBelow} then ${sfAbove}`);
  });
});
