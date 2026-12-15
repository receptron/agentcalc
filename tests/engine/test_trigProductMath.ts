// The product-to-sum expansion behind INTEG.TEXT's rule for powers and products of SIN and COS
// (trig-product-math.ts): the expanded sum equals the product, and the integrated terms differentiate back to it, at
// seeded points over generated factors; and the edge inputs directly. Rerun with TRIG_PRODUCT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { TrigName } from "../../src/engine/functions/exp-trig-integral-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { fraction, ONE, ZERO } from "../../src/engine/functions/rational-polynomial-math.ts";
import { integratedTrigTerms, linearizedTrigProduct, MAX_TRIG_DEGREE, type TrigFactor, type TrigTerm } from "../../src/engine/functions/trig-product-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TRIG_PRODUCT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const SLOPES = [-3, -2, -1, 1, 2, 3];
const INTERCEPTS = [-2, -1, 0, 1, 3];
const DENOMINATORS = [1, 2, 3];
const LARGEST_FACTORS = 3;
const LARGEST_POWER = 3;
const KINDS: readonly TrigName[] = ["SIN", "COS"];
const POINTS = [-2.5, -1, 0, 0.3, 1.7, 4];
// Sums of up to a few dozen terms of size at most 1, against a product computed directly.
const AGREEMENT = 1e-9;

const valueOf = (q: Fraction): number => Number(q.numerator) / Number(q.denominator);
const someFraction = (random: Random, numerators: number[]): Fraction => fraction(BigInt(pick(random, numerators)), BigInt(pick(random, DENOMINATORS)));

const wave = (kind: TrigName, angle: number): number => (kind === "SIN" ? Math.sin(angle) : Math.cos(angle));
const angleAt = ({ slope, intercept }: { slope: Fraction; intercept: Fraction }, t: number): number => valueOf(slope) * t + valueOf(intercept);

const productAt = (factors: readonly TrigFactor[], t: number): number =>
  factors.reduce((product, factor) => product * wave(factor.kind, angleAt(factor, t)) ** factor.power, 1);
const sumAt = (terms: readonly TrigTerm[], t: number): number =>
  terms.reduce((sum, term) => sum + valueOf(term.coefficient) * wave(term.kind, angleAt(term, t)), 0);

/** F′ for F = Σ c·kind(αt + β) + Σ (constant terms)·t, worked by hand. */
function derivativeAt({ terms, linear }: ReturnType<typeof integratedTrigTerms>, t: number): number {
  const waves = terms.reduce((sum, term) => {
    const scale = valueOf(term.coefficient) * valueOf(term.slope);
    return sum + (term.kind === "SIN" ? scale * Math.cos(angleAt(term, t)) : -scale * Math.sin(angleAt(term, t)));
  }, 0);
  return waves + sumAt(linear, t);
}

const someFactor = (random: Random): TrigFactor => ({
  kind: pick(random, KINDS),
  slope: someFraction(random, SLOPES),
  intercept: someFraction(random, INTERCEPTS),
  power: 1 + Math.floor(random() * LARGEST_POWER),
});

const closeTo = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= AGREEMENT;

describe(`linearizedTrigProduct and integratedTrigTerms (seed ${SEED}; rerun with TRIG_PRODUCT_SEED=${SEED})`, () => {
  it("expand to a sum equal to the product, and integrate to terms whose derivative is that sum", () => {
    forTrials(SEED, TRIALS, (random) => {
      const factors = Array.from({ length: 1 + Math.floor(random() * LARGEST_FACTORS) }, () => someFactor(random));
      const terms = linearizedTrigProduct(factors);
      assert.ok(terms !== null, `seed ${SEED}`);
      const integrated = integratedTrigTerms(terms);
      POINTS.forEach((t) => {
        assert.ok(closeTo(sumAt(terms, t), productAt(factors, t)), `seed ${SEED}: sum at ${t}`);
        assert.ok(closeTo(derivativeAt(integrated, t), productAt(factors, t)), `seed ${SEED}: derivative at ${t}`);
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
