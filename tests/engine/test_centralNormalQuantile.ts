// The normal quantile near ½, where the answer is small and Φ(z) − p cannot resolve it. Checked three ways:
//   - fixtures/distribution-reference.json's centralNormalQuantile, √2·erfinv(2p − 1) at 50 digits for the
//     double p the engine reads (tests/tools/generate_distribution_reference.py)
//   - the series √(2π)·d·(1 + πd²/3 + 7π²d⁴/30) in d = p − ½ over generated p (seed printed; rerun with
//     CENTRAL_QUANTILE_SEED=<seed>)
//   - monotonicity and the mirror across ½ over the same generated p

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centralNormalQuantile, isCentralProbability } from "../../src/engine/functions/central-normal-quantile-math.ts";
import { normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { normalQuantileOfLog } from "../../src/engine/functions/log-normal-tail-math.ts";
import { valuesOf } from "./formulaColumns.ts";
import { seededRandom } from "./seededRandom.ts";

// A few units in the last place: erfinv's Newton steps settle within that of the root.
const RELATIVE_TOLERANCE = 1e-15;
const TRIALS = 400;
// Below this |d| the series' first omitted term, (πd²)³ of the answer, is under the tolerance.
const SERIES_RANGE = 1e-3;
const SMALLEST_EXPONENT = -16;

interface QuantileCase {
  input: number;
  z: number;
}

/** The fixture's list under `key`, each case read as { input: its `field`, z }. */
function referenceCases(key: string, field: string): QuantileCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/distribution-reference.json", import.meta.url), "utf8"));
  const cases: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, key) : undefined;
  assert.ok(Array.isArray(cases) && cases.length > 0, `${key} cases`);
  return cases.map((value: unknown) => {
    const input: unknown = typeof value === "object" && value !== null ? Reflect.get(value, field) : undefined;
    const z: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "z") : undefined;
    assert.ok(typeof input === "number" && typeof z === "number", `${key} case`);
    return { input, z };
  });
}

const relativeError = (actual: number, expected: number): number => (expected === 0 ? Math.abs(actual) : Math.abs(actual - expected) / Math.abs(expected));

const assertClose = (actual: number, expected: number, label: string, tolerance = RELATIVE_TOLERANCE): void =>
  assert.ok(relativeError(actual, expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

describe("the normal quantile near ½ against 50-digit references", () => {
  it("matches through normalQuantile and NORM.S.INV", () => {
    const cases = referenceCases("centralNormalQuantile", "p");
    cases.forEach(({ input, z }) => assertClose(normalQuantile(input), z, `normalQuantile p=${input}`));
    const [sheetValue] = valuesOf(["=NORM.S.INV(0.4999999999)"]);
    const reference = cases.find(({ input }) => input === 0.4999999999);
    assert.ok(reference !== undefined && typeof sheetValue === "number", String(sheetValue));
    assertClose(sheetValue, reference.z, "NORM.S.INV");
  });

  // As scipy's ndtri_exp, the log form inverts the rounded e^y; callers such as truncnorm rely on e^(ln ½) being ½.
  it("answers the log form in the middle as the quantile of the rounded e^y", () => {
    referenceCases("centralNormalQuantile", "p").forEach(({ input }) => {
      const y = Math.log(input);
      assert.equal(normalQuantileOfLog(y), normalQuantile(Math.exp(y)), `y=${y}`);
    });
    const [symmetric, fromZero] = valuesOf(['=DIST("truncnorm",0.5,{-10,10,0,1E20},"ppf")', '=DIST("truncnorm",1E-20,{0,10,0,1E20},"ppf")']);
    assert.equal(symmetric, 0);
    assert.ok(typeof fromZero === "number" && fromZero >= 0, String(fromZero));
  });

  it("is 0, not −0, at ½ and NaN for NaN", () => {
    assert.ok(Object.is(normalQuantile(0.5), 0));
    assert.ok(Object.is(centralNormalQuantile(0.5), 0));
    assert.ok(Number.isNaN(centralNormalQuantile(Number.NaN)));
  });

  it("takes the middle exactly from ¼ to ¾", () => {
    const below = 0.25 - Number.EPSILON / 8;
    const above = 0.75 + Number.EPSILON / 2;
    [0.25, 0.5, 0.75].forEach((p) => assert.ok(isCentralProbability(p), String(p)));
    [below, above, 0, 1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((p) => assert.ok(!isCentralProbability(p), String(p)));
    // The Halley steps outside agree to a few ulps, not in order: they already reverse between neighbours there.
    assertClose(normalQuantile(below), normalQuantile(0.25), "at ¼");
    assertClose(normalQuantile(above), normalQuantile(0.75), "at ¾");
  });
});

const baseSeed = Number(process.env["CENTRAL_QUANTILE_SEED"] ?? Date.now() % 1_000_000);

/** A p = ½ + d with |d| spread over many scales below SERIES_RANGE, and d exactly p − ½. */
function nearHalf(random: () => number): { p: number; d: number } {
  const magnitude = SERIES_RANGE * 10 ** (SMALLEST_EXPONENT * random());
  const p = 0.5 + (random() < 0.5 ? -magnitude : magnitude);
  return { p, d: p - 0.5 };
}

const series = (d: number): number => {
  const squared = Math.PI * d * d;
  return Math.sqrt(2 * Math.PI) * d * (1 + squared / 3 + (7 * squared * squared) / 30);
};

describe(`the normal quantile near ½ over generated p (seed ${baseSeed}; rerun with CENTRAL_QUANTILE_SEED=${baseSeed})`, () => {
  it("follows the series in p − ½", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const { p, d } = nearHalf(random);
      assertClose(normalQuantile(p), series(d), `seed ${baseSeed} p=${p}`);
    });
  });

  // Rises at the grid's spacing; between adjacent doubles erfinv's last place can reverse, as Halley's did more often.
  it("rises with p over a grid and mirrors across ½", () => {
    const random = seededRandom(baseSeed + 1);
    const ps = Array.from({ length: TRIALS }, () => 0.5 + random() / 4).sort((first, second) => first - second);
    const zs = ps.map(normalQuantile);
    zs.slice(1).forEach((z, index) => assert.ok(z >= (zs[index] ?? z), `seed ${baseSeed} p=${ps[index + 1]}`));
    // 1 − p is exact for p in [½, ¾], so both sides ask the same question.
    ps.forEach((p) => assert.equal(normalQuantile(1 - p), p === 0.5 ? 0 : -normalQuantile(p), `seed ${baseSeed} p=${p}`));
  });
});
