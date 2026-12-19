// The standard normal CDF summed from Φ's series in double-double for |z| ≤ 4.5, against
// fixtures/normal-cdf-nearest-reference.json (tests/tools/generate_normal_cdf_nearest_reference.py):
//   - normalCdf lands on the double nearest Φ(z) at every generated z within the reach, both tails and a subnormal z,
//     and its truncated series rounds as the untruncated one does
//   - beyond the reach the gamma tail is kept: the nearest double in the upper tail, main's answers in the lower one
//   - NORM.S.DIST, NORM.DIST and NORMSDIST answer the nearest double at #321's arguments
//   - the quantile, which steps on normalCdf below 1e-5, lands on the nearest double there away from halfway
//   - ±0, ±Infinity and NaN

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalCdf, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { normalCdfExcess } from "../../src/engine/functions/normal-cdf-excess-math.ts";
import { valuesOf } from "./formulaColumns.ts";

// Halley steps on a Φ rounded to the nearest double leave z this share of a unit from the root, an observed scale.
const HALFWAY_MARGIN = 1 / 32;

interface CdfCase {
  z: number;
  cdf: number;
}

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/normal-cdf-nearest-reference.json", import.meta.url), "utf8"));
const listOf = (key: string): unknown[] => {
  const list: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, key) : undefined;
  assert.ok(Array.isArray(list) && list.length > 0, key);
  return list;
};
const fieldOf = (value: unknown, field: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, field) : undefined);
const numberField = (value: unknown, field: string): number => {
  const read = fieldOf(value, field);
  assert.ok(typeof read === "number", field);
  return read;
};
const textField = (value: unknown, field: string): string => {
  const read = fieldOf(value, field);
  assert.ok(typeof read === "string", field);
  return read;
};
const cdfCasesOf = (key: string): CdfCase[] => listOf(key).map((value) => ({ z: numberField(value, "z"), cdf: numberField(value, "cdf") }));
const formulaCases = listOf("formula").map((value) => ({ formula: textField(value, "formula"), cdf: numberField(value, "cdf") }));
const quantileCases = listOf("quantile").map((value) => ({
  p: numberField(value, "p"),
  z: numberField(value, "z"),
  fromHalfway: numberField(value, "fromHalfway"),
}));

const assertNearest = ({ z, cdf }: CdfCase): void => assert.ok(Object.is(normalCdf(z), cdf), `z=${z}: ${normalCdf(z)} vs ${cdf}`);

describe("the normal CDF within the series' reach", () => {
  it("lands on the rounded 60-digit Φ at every generated z", () => {
    cdfCasesOf("cdf").forEach(assertNearest);
  });

  it("cuts the series without moving a double: the untruncated sum, normalCdfExcess(z, 0), rounds alike", () => {
    cdfCasesOf("cdf").forEach(({ z }) => assert.ok(Object.is(normalCdf(z), normalCdfExcess(z, 0)), `z=${z}`));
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
  it("lands on the rounded Φ in the upper tail", () => {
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
      const neighbours = [z, nextAfter(z, -Infinity), nextAfter(z, Infinity)];
      assert.ok(fromHalfway < HALFWAY_MARGIN ? neighbours.includes(answer) : Object.is(answer, z), `p=${p}: ${answer} vs ${z}`);
    });
  });
});
