// The product-to-sum expansion behind INTEG.TEXT's rule for powers and products of SIN and COS, or of SINH and COSH
// (trig-product-math.ts): the expanded sum equals the product, and the integrated terms differentiate back to it, at
// seeded points over generated factors; and the edge inputs directly. Rerun with TRIG_PRODUCT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { fraction, ONE, ZERO } from "../../src/engine/functions/rational-polynomial-math.ts";
import {
  integratedTrigTerms,
  linearizedTrigProduct,
  MAX_TRIG_DEGREE,
  type TrigFactor,
  type TrigTerm,
  type WaveName,
} from "../../src/engine/functions/trig-product-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TRIG_PRODUCT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const SLOPES = [-3, -2, -1, 1, 2, 3];
const INTERCEPTS = [-2, -1, 0, 1, 3];
const DENOMINATORS = [1, 2, 3];
const LARGEST_FACTORS = 3;
const LARGEST_POWER = 3;
const FAMILIES: readonly (readonly WaveName[])[] = [
  ["SIN", "COS"],
  ["SINH", "COSH"],
];
const POINTS = [-2.5, -1, 0, 0.3, 1.7, 4];
// Sums of up to a few dozen terms, against a product computed directly, relative to the largest term's size.
const AGREEMENT = 1e-9;

const valueOf = (q: Fraction): number => Number(q.numerator) / Number(q.denominator);
const someFraction = (random: Random, numerators: number[]): Fraction => fraction(BigInt(pick(random, numerators)), BigInt(pick(random, DENOMINATORS)));

const WAVES: Readonly<Record<WaveName, (angle: number) => number>> = { SIN: Math.sin, COS: Math.cos, SINH: Math.sinh, COSH: Math.cosh };
// d/dθ of each function, so the integrated terms can be differentiated by hand.
const SLOPES_OF: Readonly<Record<WaveName, (angle: number) => number>> = {
  SIN: Math.cos,
  COS: (angle) => -Math.sin(angle),
  SINH: Math.cosh,
  COSH: Math.sinh,
};
const wave = (kind: WaveName, angle: number): number => WAVES[kind](angle);
const angleAt = ({ slope, intercept }: { slope: Fraction; intercept: Fraction }, t: number): number => valueOf(slope) * t + valueOf(intercept);

const productAt = (factors: readonly TrigFactor[], t: number): number =>
  factors.reduce((product, factor) => product * wave(factor.kind, angleAt(factor, t)) ** factor.power, 1);
const sumAt = (terms: readonly TrigTerm[], t: number): number =>
  terms.reduce((sum, term) => sum + valueOf(term.coefficient) * wave(term.kind, angleAt(term, t)), 0);

/** F′ for F = Σ c·kind(αt + β) + Σ (constant terms)·t, worked by hand. */
function derivativeAt({ terms, linear }: ReturnType<typeof integratedTrigTerms>, t: number): number {
  const waves = terms.reduce((sum, term) => sum + valueOf(term.coefficient) * valueOf(term.slope) * SLOPES_OF[term.kind](angleAt(term, t)), 0);
  return waves + sumAt(linear, t);
}

const someFactor = (random: Random, kinds: readonly WaveName[]): TrigFactor => ({
  kind: pick(random, kinds),
  slope: someFraction(random, SLOPES),
  intercept: someFraction(random, INTERCEPTS),
  power: 1 + Math.floor(random() * LARGEST_POWER),
});

const closeTo = (actual: number, expected: number, size: number): boolean => Math.abs(actual - expected) <= AGREEMENT * Math.max(1, size);

const isHyperbolic = (kind: WaveName): boolean => kind === "SINH" || kind === "COSH";

/** A bound on every term of the expansion at t: 1 for SIN and COS, COSH of the angles' total size for SINH and COSH. */
const sizeAt = (factors: readonly TrigFactor[], t: number): number =>
  Math.cosh(factors.reduce((sum, factor) => sum + (isHyperbolic(factor.kind) ? Math.abs(angleAt(factor, t)) * factor.power : 0), 0));

describe(`linearizedTrigProduct and integratedTrigTerms (seed ${SEED}; rerun with TRIG_PRODUCT_SEED=${SEED})`, () => {
  it("expand to a sum equal to the product, and integrate to terms whose derivative is that sum", () => {
    forTrials(SEED, TRIALS, (random) => {
      const kinds = pick(random, FAMILIES);
      const factors = Array.from({ length: 1 + Math.floor(random() * LARGEST_FACTORS) }, () => someFactor(random, kinds));
      const terms = linearizedTrigProduct(factors);
      assert.ok(terms !== null, `seed ${SEED}`);
      const integrated = integratedTrigTerms(terms);
      POINTS.forEach((t) => {
        const size = sizeAt(factors, t);
        assert.ok(closeTo(sumAt(terms, t), productAt(factors, t), size), `seed ${SEED}: sum at ${t}`);
        assert.ok(closeTo(derivativeAt(integrated, t), productAt(factors, t), size), `seed ${SEED}: derivative at ${t}`);
      });
      // Every angle is normalized and merged: nonnegative slope, no repeated kind and angle, no zero coefficient.
      const keys = terms.map(({ kind, slope, intercept }) => `${kind}:${valueOf(slope)}:${valueOf(intercept)}`);
      assert.equal(new Set(keys).size, keys.length, `seed ${SEED}: merged`);
      assert.ok(
        terms.every(({ slope, coefficient }) => slope.numerator >= 0n && coefficient.numerator !== 0n),
        `seed ${SEED}: normalized`,
      );
    });
  });
});

describe("linearizedTrigProduct's edge inputs", () => {
  const sine: TrigFactor = { kind: "SIN", slope: ONE, intercept: ZERO, power: 1 };

  it("leaves one factor as itself and an empty product as 1", () => {
    assert.deepEqual(linearizedTrigProduct([sine]), [{ kind: "SIN", slope: ONE, intercept: ZERO, coefficient: ONE }]);
    assert.deepEqual(linearizedTrigProduct([]), [{ kind: "COS", slope: ZERO, intercept: ZERO, coefficient: ONE }]);
  });

  it("drops the SIN(0) term, so SIN(x)·COS(x) is one term", () => {
    const terms = linearizedTrigProduct([sine, { ...sine, kind: "COS" }]);
    assert.deepEqual(terms, [{ kind: "SIN", slope: fraction(2n), intercept: ZERO, coefficient: fraction(1n, 2n) }]);
  });

  it("expands a hyperbolic product from COSH(0), so SINH(x)² is ½COSH(2x) − ½", () => {
    const sinh: TrigFactor = { ...sine, kind: "SINH", power: 2 };
    assert.deepEqual(linearizedTrigProduct([sinh]), [
      { kind: "COSH", slope: ZERO, intercept: ZERO, coefficient: fraction(-1n, 2n) },
      { kind: "COSH", slope: fraction(2n), intercept: ZERO, coefficient: fraction(1n, 2n) },
    ]);
  });

  it("declines circular and hyperbolic factors together", () => {
    assert.equal(linearizedTrigProduct([sine, { ...sine, kind: "SINH" }]), null);
    assert.equal(
      linearizedTrigProduct([
        { ...sine, kind: "COSH" },
        { ...sine, kind: "COS" },
      ]),
      null,
    );
  });

  it("declines a power below 1, a fractional power and a total power past the cap", () => {
    assert.equal(linearizedTrigProduct([{ ...sine, power: 0 }]), null);
    assert.equal(linearizedTrigProduct([{ ...sine, power: -1 }]), null);
    assert.equal(linearizedTrigProduct([{ ...sine, power: 1.5 }]), null);
    assert.equal(linearizedTrigProduct([{ ...sine, power: MAX_TRIG_DEGREE + 1 }]), null);
    assert.notEqual(linearizedTrigProduct([{ ...sine, power: MAX_TRIG_DEGREE }]), null);
  });

  it("leaves a term without slope among the constants that multiply x", () => {
    const { terms, linear } = integratedTrigTerms([{ kind: "COS", slope: ZERO, intercept: ONE, coefficient: ONE }]);
    assert.deepEqual(terms, []);
    assert.deepEqual(linear, [{ kind: "COS", slope: ZERO, intercept: ONE, coefficient: ONE }]);
  });
});
