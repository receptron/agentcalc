// The normal quantile from 1e-5 to 1 − 1e-5, refined on Φ − p in double-double, against
// fixtures/normal-quantile-nearest-reference.json (tests/tools/generate_normal_quantile_nearest_reference.py):
//   - normalQuantile and NORM.S.INV land on the double nearest √2·erfinv(2p − 1) at every generated p, including p
//     whose quantile lies within a hundredth of a unit of halfway between two doubles, some inside the engine's screen
//   - the rounding decision, from Φ − p at either double beside halfway, keeps the nearer one at every such p
//   - outside the band, engine snapshots of main's answers, which the series must not move
//   - normalCdfExcess keeps Φ(z) − p far below a double's own spacing at p

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalDensity, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { nearerDouble } from "../../src/engine/functions/nearer-double-math.ts";
import { normalCdfExcess } from "../../src/engine/functions/normal-cdf-excess-math.ts";
import { valuesOf } from "./formulaColumns.ts";

// A double's spacing at p is 2^-52·p; the excess is held to a millionth of it.
const EXCESS_TOLERANCE = 2 ** -72;

interface QuantileCase {
  p: number;
  z: number;
}

interface ExcessCase {
  z: number;
  p: number;
  excess: number;
}

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/normal-quantile-nearest-reference.json", import.meta.url), "utf8"));
const listOf = (key: string): unknown[] => {
  const list: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, key) : undefined;
  assert.ok(Array.isArray(list) && list.length > 0, key);
  return list;
};
const numberField = (value: unknown, field: string): number => {
  const read: unknown = typeof value === "object" && value !== null ? Reflect.get(value, field) : undefined;
  assert.ok(typeof read === "number", field);
  return read;
};
const quantileCasesOf = (key: string): QuantileCase[] => listOf(key).map((value) => ({ p: numberField(value, "p"), z: numberField(value, "z") }));
const quantileCases = quantileCasesOf("quantile");
const halfwayCases = quantileCasesOf("halfway");
const halfwayTowards = listOf("halfway").map((value) => numberField(value, "toward"));
const excessCases: ExcessCase[] = listOf("excess").map((value) => ({
  z: numberField(value, "z"),
  p: numberField(value, "p"),
  excess: numberField(value, "excess"),
}));

describe("the normal quantile on the nearest double", () => {
  it("lands on the rounded 60-digit quantile at every generated p", () => {
    quantileCases.forEach(({ p, z }) => assert.ok(Object.is(normalQuantile(p), z), `p=${p}: ${normalQuantile(p)} vs ${z}`));
  });

  it("lands on the nearer double where the quantile is near halfway between two", () => {
    halfwayCases.forEach(({ p, z }) => assert.ok(Object.is(normalQuantile(p), z), `p=${p}: ${normalQuantile(p)} vs ${z}`));
  });

  it("answers NORM.S.INV at #311's probabilities as the rounded quantile", () => {
    const named = [0.04315, 0.025, 0.05, 0.1, 0.2];
    const answers = valuesOf(named.map((p) => `=NORM.S.INV(${p})`));
    named.forEach((p, index) => {
      const reference = quantileCases.find((entry) => entry.p === p);
      assert.ok(reference !== undefined, `p=${p} in the fixture`);
      assert.equal(answers[index], reference.z, `NORM.S.INV(${p})`);
    });
  });
});

// Engine snapshots, not references: main's answers just outside [1e-5, 1 − 1e-5], from Halley steps on the double Φ.
// Some are a unit from the nearest double (at 9.999999999999977e-6 it is −4.2648907939228256); they must not move.
const OUTSIDE_BAND_SNAPSHOTS: [number, number][] = [
  [9.999999999999977e-6, -4.264890793922825],
  [9.99999999e-6, -4.264890794146102],
  [5e-6, -4.417173413469023],
  [1e-6, -4.753424308822899],
  [1e-8, -5.612001244174789],
  [1e-100, -21.273453560965322],
  [0.999991, 4.288356536725567],
  [0.9999998, 5.068957749712317],
  [0.9999999, 5.199337582290661],
  [0.9999999999, 6.361340889697422],
];

describe("the rounding decision beside halfway", () => {
  const offsetAt = (z: number, p: number): number => -normalCdfExcess(z, p) / normalDensity(z);

  it("keeps the nearer double, and moves to it from the far one", () => {
    halfwayCases.forEach(({ p, z }, index) => {
      const far = nextAfter(z, halfwayTowards[index] ?? 0);
      assert.ok(Object.is(nearerDouble(z, offsetAt(z, p)), z), `kept at p=${p}`);
      assert.ok(Object.is(nearerDouble(far, offsetAt(far, p)), z), `moved at p=${p}`);
    });
  });

  it("keeps z where the root is z itself", () => {
    assert.ok(Object.is(nearerDouble(1, 0), 1));
  });
});

describe("the normal quantile outside the series' band", () => {
  it("keeps main's answers, bit for bit", () => {
    OUTSIDE_BAND_SNAPSHOTS.forEach(([p, z]) => assert.ok(Object.is(normalQuantile(p), z), `p=${p}: ${normalQuantile(p)} vs ${z}`));
  });
});

describe("Φ(z) − p in double-double", () => {
  it("matches the 60-digit difference within a millionth of p's spacing", () => {
    excessCases.forEach(({ z, p, excess }) => {
      const error = Math.abs(normalCdfExcess(z, p) - excess);
      assert.ok(error <= EXCESS_TOLERANCE * p, `z=${z} p=${p}: ${normalCdfExcess(z, p)} vs ${excess}`);
    });
  });

  it("is exactly 0 at the median", () => {
    assert.ok(Object.is(normalCdfExcess(0, 0.5), 0));
  });
});
