// The gcd and extended gcd of rational polynomials worked over the integers (#505): the monic gcd that divides both,
// and the cofactors of least degree, for drawn products with shared factors, fractions, zeros and reversed degrees.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  fraction,
  polyAdd,
  polyDivide,
  polyExtendedGcd,
  polyGcd,
  polyMultiply,
  type RationalPolynomial,
} from "../../src/engine/functions/rational-polynomial-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { pseudoDivision, subresultantCofactors, withoutContent } from "../../src/engine/functions/integer-remainder-sequence-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

const SEED = 505;
const TRIALS = 300;
const MAX_DEGREE = 5;
const NUMERATORS = [-7n, -3n, -1n, 0n, 1n, 2n, 5n, 11n];
const DENOMINATORS = [1n, 1n, 2n, 3n, 10n, 1000n];

const poly = (...coefficients: bigint[]): Fraction[] => coefficients.map((c) => fraction(c));
const show = (p: RationalPolynomial): string => p.map((q) => `${q.numerator}/${q.denominator}`).join(" ");

function drawn(random: Random, degree: number): Fraction[] {
  const coefficients = Array.from({ length: degree + 1 }, () => fraction(pick(random, NUMERATORS), pick(random, DENOMINATORS)));
  return coefficients.map((c, k) => (k === degree && c.numerator === 0n ? fraction(1n) : c));
}

const randomDegree = (random: Random): number => Math.floor(random() * (MAX_DEGREE + 1));
const divides = (divisor: RationalPolynomial, p: RationalPolynomial): boolean => polyDivide(p, divisor).remainder.length === 0;
const isMonic = (p: RationalPolynomial): boolean => p.length === 0 || (p.at(-1)?.numerator === 1n && p.at(-1)?.denominator === 1n);

/** A pair sharing a drawn factor, each with a drawn cofactor. */
function sharingPair(random: Random): [Fraction[], Fraction[]] {
  const common = drawn(random, randomDegree(random));
  return [polyMultiply(common, drawn(random, randomDegree(random))), polyMultiply(common, drawn(random, randomDegree(random)))];
}

describe("polyGcd over the integers (#505)", () => {
  it("answers a monic common divisor whose cofactors share nothing", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, b] = sharingPair(random);
      const common = polyGcd(a, b);
      assert.ok(isMonic(common) && divides(common, a) && divides(common, b), `${show(a)} | ${show(b)}`);
      const rest = polyGcd(polyDivide(a, common).quotient, polyDivide(b, common).quotient);
      assert.deepEqual(rest, poly(1n), `${show(a)} | ${show(b)}`);
    });
  });
  it("answers the zero polynomial's cases as before", () => {
    assert.deepEqual(polyGcd([], []), []);
    assert.deepEqual(polyGcd([], poly(2n, 4n)), [fraction(1n, 2n), fraction(1n)]);
    assert.deepEqual(polyGcd(poly(0n, 3n), []), poly(0n, 1n));
    assert.deepEqual(polyGcd(poly(6n), poly(0n, 0n, 9n)), poly(1n));
  });
  it("keeps fractions exact: (x − 1/3)(x + 2/7) with (x − 1/3)(3x − 5/2)", () => {
    const shared = [fraction(-1n, 3n), fraction(1n)];
    const a = polyMultiply(shared, [fraction(2n, 7n), fraction(1n)]);
    const b = polyMultiply(shared, [fraction(-5n, 2n), fraction(3n)]);
    assert.deepEqual(polyGcd(a, b), shared);
  });
});

describe("polyExtendedGcd over the integers (#505)", () => {
  it("answers s·a + t·b = gcd with the cofactors of least degree", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, b] = sharingPair(random);
      const { s, t, gcd } = polyExtendedGcd(a, b);
      const where = `${show(a)} | ${show(b)}`;
      assert.deepEqual(gcd, polyGcd(a, b), where);
      assert.deepEqual(polyAdd(polyMultiply(s, a), polyMultiply(t, b)), gcd, where);
      assert.ok(s.length <= Math.max(1, b.length - gcd.length), where);
      assert.ok(t.length <= Math.max(1, a.length - gcd.length), where);
    });
  });
  it("answers either order and a zero partner", () => {
    const [a, b] = [poly(-1n, 0n, 1n), poly(1n, 1n)];
    assert.deepEqual(polyExtendedGcd(a, b), { s: [], t: poly(1n), gcd: poly(1n, 1n) });
    assert.deepEqual(polyExtendedGcd(b, a), { s: poly(1n), t: [], gcd: poly(1n, 1n) });
    assert.deepEqual(polyExtendedGcd(poly(0n, 2n), []), { s: [fraction(1n, 2n)], t: [], gcd: poly(0n, 1n) });
    assert.deepEqual(polyExtendedGcd([], poly(4n)), { s: [], t: [fraction(1n, 4n)], gcd: poly(1n) });
  });
});

describe("integer-remainder-sequence-math", () => {
  it("pseudo-divides: lc(b)^(deg a − deg b + 1)·a = q·b + r", () => {
    const [a, b] = [
      [3n, 0n, 1n, 2n],
      [1n, 3n],
    ];
    const { quotient, remainder } = pseudoDivision(a, b);
    assert.deepEqual(quotient, [-1n, 3n, 18n]);
    assert.deepEqual(remainder, [82n]);
  });
  it("takes out the content and declines nothing a drawn pair reaches", () => {
    assert.deepEqual(withoutContent([6n, -9n, 12n]), [2n, -3n, 4n]);
    assert.notEqual(subresultantCofactors([-1n, 0n, 0n, 1n], [1n, 2n]), null);
  });
});

describe("the issue's dense degree-60 cells answer", () => {
  const DENSE =
    "{-662.102,-758.802,829.839,-857.163,782.238,-993.513,-135.164,-950.914,-375.907,347.802,-882.729,547.499,-633.277,-699.475,-983.042,810.057,-2.952,593.713,276.616,573.606,189.396,594.056,-305.503,-805.365,309.411,235.299,-455.172,-305.415,135.617,-52.802,73.404,-869.16,873.386,618.366,286.083,-72.098,505.429,268.516,360.759,481.639,-926.467,440.921,-277.947,857.746,226.003,-691.793,249.936,-385.502,878.187,356.282,-771.849,-462.745,-507.732,943.763,-799.838,177.865,-586.995,-854.923,871.904,817.433,-377.087}";
  const answerOf = (formula: string): unknown => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }])[0]?.data[0]?.[0];
  it("POLYGCD of the polynomial with itself has its degree, and APART of its reciprocal answers", () => {
    assert.equal(answerOf(`=COLUMNS(POLYGCD(${DENSE},${DENSE}))`), DENSE.split(",").length);
    assert.equal(answerOf(`=ISERROR(INDEX(APART({1},${DENSE}),1,1))`), false);
  });
});
