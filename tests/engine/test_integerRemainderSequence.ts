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
import {
  type IntegerPolynomial,
  longSharedLead,
  primitiveGcd,
  withoutSharedPowers,
  pseudoDivision,
  subresultantCofactors,
  withoutContent,
} from "../../src/engine/functions/integer-remainder-sequence-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { COPRIMALITY_PRIME, fromCoefficients, gcdMod, integersProvedCoprime } from "../../src/engine/functions/modular-polynomial-math.ts";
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
  it("answers inputs that are multiples of each other with the second's cofactor", () => {
    assert.deepEqual(polyExtendedGcd(poly(2n, 2n), poly(-3n, -3n)), { s: [], t: [fraction(-1n, 3n)], gcd: poly(1n, 1n) });
  });
});

const LONG_DIVIDEND = 6000;
const FIBONACCI_STEPS = 20000;

const integerTrimmed = (p: readonly bigint[]): bigint[] => p.slice(0, p.findLastIndex((c) => c !== 0n) + 1);
const integerSum = (p: IntegerPolynomial, q: IntegerPolynomial): bigint[] =>
  integerTrimmed(Array.from({ length: Math.max(p.length, q.length) }, (_, k) => (p[k] ?? 0n) + (q[k] ?? 0n)));
function integerProduct(p: IntegerPolynomial, q: IntegerPolynomial): bigint[] {
  const product = Array.from({ length: Math.max(0, p.length + q.length - 1) }, () => 0n);
  p.forEach((x, i) => q.forEach((y, j) => (product[i + j] = (product[i + j] ?? 0n) + x * y)));
  return integerTrimmed(product);
}

/** Consecutive Fibonacci numbers, coprime, whose Euclid takes `steps` steps. */
const fibonacciPair = (steps: number): [bigint, bigint] => Array.from({ length: steps }).reduce<[bigint, bigint]>(([x, y]) => [y, x + y], [1n, 1n]);

/** Integer polynomials a and b, deg a ≥ deg b ≥ 0, sometimes sharing a factor; equal degrees included. */
function orderedIntegerPair(random: Random): [bigint[], bigint[]] {
  const integers = (degree: number): bigint[] => [...Array.from({ length: degree }, () => pick(random, NUMERATORS)), pick(random, [-3n, -1n, 1n, 2n, 7n])];
  const shared = random() < 1 / 2 ? integers(randomDegree(random)) : [1n];
  const [first, second] = [integers(randomDegree(random)), integers(randomDegree(random))];
  const [a, b] = [integerProduct(shared, first), integerProduct(shared, second)];
  return a.length >= b.length ? [a, b] : [b, a];
}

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
  it("pseudo-divides a long dividend by a short divisor", () => {
    const [a, b] = [Array.from({ length: LONG_DIVIDEND }, () => 1n), [1n, 2n]];
    const { quotient, remainder } = pseudoDivision(a, b);
    const scaled = a.map((c) => c * 2n ** BigInt(a.length - 1));
    assert.deepEqual(integerSum(integerProduct(quotient, b), remainder), scaled);
  });
  it("takes out the content, also of coefficients whose gcd takes many steps", () => {
    assert.deepEqual(withoutContent([6n, -9n, 12n]), [2n, -3n, 4n]);
    const [f, g] = fibonacciPair(FIBONACCI_STEPS);
    assert.deepEqual(withoutContent([f, g]), [f, g]);
  });
  it("takes out the gcd's content: x(x² + 1) with x(2x + 1) leaves x, not 5x", () => {
    // Times x, so the pair shares a factor and the sequence runs rather than the coprimality check.
    assert.deepEqual(primitiveGcd([0n, 1n, 0n, 1n], [0n, 1n, 2n]), [0n, 1n]);
    // x(x³ + 3x + 1) with x(x² + 2): the remainder x(x + 1), then 3x.
    assert.deepEqual(primitiveGcd([0n, 1n, 3n, 0n, 1n], [0n, 2n, 0n, 1n]), [0n, 1n]);
  });
  it("forms s·a + t·b = r for drawn integer pairs, of equal degrees and of degree drops, declining none", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, b] = orderedIntegerPair(random);
      const sequence = subresultantCofactors(a, b);
      assert.ok(sequence !== null, `${a.join(" ")} | ${b.join(" ")}`);
      assert.deepEqual(integerSum(integerProduct(sequence.s, a), integerProduct(sequence.t, b)), sequence.r, `${a.join(" ")} | ${b.join(" ")}`);
    });
  });
});

const DENSE_LENGTH = 61;
const LONG_PAIRS = 400;
const RECIPROCAL_TERMS = 2000;
const LARGE_POWER = 980n;
const [SECOND_PRIME_START, SECOND_PRIME_POWER, SECOND_PRIME_CONSTANT] = [307n, 957n, 3709n];
const SECOND_COPRIMALITY_PRIME = 67108837;
const RECIPROCAL_BASE = 999999;
const HUGE = 1e150;
const generator = { state: 505 };
/** A linear congruential draw of coefficients, the even ones near 1e150 and the odd ones below 1e5. */
const drawnCoefficients = (): number[] =>
  Array.from({ length: DENSE_LENGTH }, (_, k) => {
    generator.state = (Math.imul(1664525, generator.state) + 1013904223) >>> 0;
    const small = generator.state % 100000;
    return k % 2 === 1 ? small : (small + 1) * HUGE;
  });

describe("the issue's dense degree-60 cells answer", () => {
  const DENSE =
    "{-662.102,-758.802,829.839,-857.163,782.238,-993.513,-135.164,-950.914,-375.907,347.802,-882.729,547.499,-633.277,-699.475,-983.042,810.057,-2.952,593.713,276.616,573.606,189.396,594.056,-305.503,-805.365,309.411,235.299,-455.172,-305.415,135.617,-52.802,73.404,-869.16,873.386,618.366,286.083,-72.098,505.429,268.516,360.759,481.639,-926.467,440.921,-277.947,857.746,226.003,-691.793,249.936,-385.502,878.187,356.282,-771.849,-462.745,-507.732,943.763,-799.838,177.865,-586.995,-854.923,871.904,817.433,-377.087}";
  const answerOf = (formula: string): unknown => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }])[0]?.data[0]?.[0];
  it("POLYGCD of the polynomial with itself has its degree, and APART of its reciprocal answers", () => {
    assert.equal(answerOf(`=COLUMNS(POLYGCD(${DENSE},${DENSE}))`), DENSE.split(",").length);
    assert.equal(answerOf(`=ISERROR(INDEX(APART({1},${DENSE}),1,1))`), false);
  });
  it("POLYGCD of a long polynomial and a short one with a large leading coefficient is 1", () => {
    const long = Array.from({ length: LONG_PAIRS }, (_, k) => [k === 0 ? 2 : 1, "1E+150"]).flat();
    assert.equal(answerOf(`=POLYGCD({${long.join(",")}},{1,1E+150})`), 1);
  });
  it("POLYGCD of two long polynomials differing by a large constant is 1", () => {
    const shared = Array.from({ length: 2 * LONG_PAIRS }, (_, k) => (k === 0 ? 0 : 1));
    assert.equal(answerOf(`=POLYGCD({${["1E+150", ...shared.slice(1)].join(",")}},{${shared.join(",")}})`), 1);
  });
  it("POLYGCD of a long pair whose every division by a large leading coefficient is exact shares that factor", () => {
    const shared = [1n, 10n ** 15n];
    const shifted = (k: number): bigint[] => [...Array.from({ length: k }, () => 0n), ...shared];
    const sum = [0, 256, 384, 448, 480, 496, 504, 508, 510].map(shifted).reduce((p, q) => integerSum(p, q), []);
    assert.equal(answerOf(`=COLUMNS(POLYGCD({${shifted(511).join(",")}},{${sum.join(",")}}))`), shared.length);
    const twiceAndSum = integerSum(
      shifted(511).map((c) => 2n * c),
      sum,
    );
    const asFractions = (p: readonly bigint[]): Fraction[] => p.map((c) => fraction(c));
    assert.equal(polyGcd(asFractions(shifted(511)), asFractions(twiceAndSum)).length, shared.length);
  });
  it("a coprime pair of large-coefficient Fibonacci-like polynomials is answered without its sequence", () => {
    const [last, partner] = fibonacciLikePair(2n ** LARGE_POWER, 1n);
    const asFractions = (p: readonly bigint[]): Fraction[] => p.map((c) => fraction(c));
    assert.deepEqual(polyGcd(asFractions(last), asFractions(partner)), [fraction(1n)]);
    assert.ok(integersProvedCoprime(last, partner));
    assert.ok(!integersProvedCoprime(integerProduct(last, [1n, 1n]), integerProduct(partner, [1n, 1n])));
  });
  it("the gcd of a long polynomial of distinct denominators with 1 is 1", () => {
    const reciprocals = Array.from({ length: RECIPROCAL_TERMS }, (_, i) => fraction(1n, BigInt(RECIPROCAL_BASE - 2 * i)));
    assert.deepEqual(polyGcd(reciprocals, [fraction(1n)]), [fraction(1n)]);
    assert.deepEqual(polyGcd(reciprocals, []), polyGcd(reciprocals, reciprocals));
  });
  it("POLYGCD of two long polynomials whose difference is short is 1", () => {
    const tail = Array.from({ length: LONG_PAIRS - 1 }, () => [1, "1E+150"]).flat();
    assert.equal(answerOf(`=POLYGCD({3,2E+150,${tail.join(",")}},{2,1E+150,${tail.join(",")}})`), 1);
  });
  it("POLYGCD of coprime degree-60 polynomials with coefficients far apart in size is 1", () => {
    const [a, b] = [drawnCoefficients(), drawnCoefficients()];
    assert.equal(answerOf(`=POLYGCD({${a.join(",")}},{${b.join(",")}})`), 1);
  });
});

/** F₀ = start, F₁ = constant + slope·x, Fₖ = x·Fₖ₋₁ + Fₖ₋₂, as far as the dense length: its last member and 2Fₙ₋₁ − Fₙ₋₃. */
function fibonacciLikePair(start: bigint, constant: bigint, slope = start): [bigint[], bigint[]] {
  const chain = [[start], [constant, slope]];
  Array.from({ length: DENSE_LENGTH - 2 }).forEach(() => chain.push(integerSum([0n, ...(chain.at(-1) ?? [])], chain.at(-2) ?? [])));
  const [last = [], before = [], third = []] = [chain.at(-1), chain.at(-2), chain.at(-4)];
  return [
    last,
    integerSum(
      before.map((c) => 2n * c),
      third.map((c) => -c),
    ),
  ];
}

describe("Fibonacci-like pairs with large leading coefficients", () => {
  it("a pair sharing x + 1/L answers its degree-one gcd on both routes", () => {
    const [last, partner] = fibonacciLikePair(0n, 1n, 2n ** LARGE_POWER);
    const asFractions = (p: readonly bigint[]): Fraction[] => p.map((c) => fraction(c));
    assert.deepEqual(polyGcd(asFractions(last), asFractions(partner)), [fraction(1n, 2n ** LARGE_POWER), fraction(1n)]);
    assert.deepEqual(primitiveGcd(last, partner), [1n, 2n ** LARGE_POWER]);
  });
  it("its leading coefficients share a long factor, long powers of which the first subresultant member carries", () => {
    const [last, partner] = fibonacciLikePair(0n, 1n, 2n ** LARGE_POWER);
    const shared = longSharedLead(last, partner);
    assert.equal(shared, 2n ** LARGE_POWER);
    const member = subresultantMember(last, partner);
    const reduced = withoutSharedPowers(member, 2n ** LARGE_POWER);
    assert.ok(reduced !== null && reduced.length === member.length);
    assert.ok(withoutSharedPowers(withoutContent(member), 2n ** LARGE_POWER) === null);
  });
  it("a shared factor short beside the coefficients, or one the member's ends do not hold, is not looked for", () => {
    assert.equal(longSharedLead([1n, 10n ** 40n, 6n], [7n, 10n ** 40n, 4n]), null);
    assert.equal(longSharedLead([1n, 1n, 6n], [1n, 1n, 5n]), null);
    assert.equal(longSharedLead([1n, 2n ** 64n], [3n, 2n ** 64n]), 2n ** 64n);
    const [fibonacciLow, fibonacciHigh] = [3416454622906707n, 5527939700884757n].map((c) => c * 2n ** 960n);
    assert.equal(longSharedLead([0n, 1n, fibonacciLow], [0n, 1n, fibonacciHigh]), null);
    assert.equal(withoutSharedPowers([2n ** 10n, 2n ** 64n], 2n ** 64n), null);
    assert.equal(withoutSharedPowers([5n, 2n ** 64n], 2n ** 64n), null);
    assert.equal(withoutSharedPowers([8n, 1n, 8n], 8n), null);
    assert.deepEqual(withoutSharedPowers([2n ** 64n, 2n ** 65n], 2n ** 64n * 5n), [1n, 2n]);
  });
  it("a Fibonacci-like pair whose gcd modulo the first prime keeps a factor is proved by the second", () => {
    const [last, partner] = fibonacciLikePair(SECOND_PRIME_START * 2n ** SECOND_PRIME_POWER, SECOND_PRIME_CONSTANT);
    const modulo = (p: readonly bigint[]): number[] => fromCoefficients(p, COPRIMALITY_PRIME);
    assert.ok(gcdMod(modulo(last), modulo(partner), COPRIMALITY_PRIME).length > 1);
    assert.ok(integersProvedCoprime(last, partner));
    const asFractions = (p: readonly bigint[]): Fraction[] => p.map((c) => fraction(c));
    assert.deepEqual(polyGcd(asFractions(last), asFractions(partner)), [fraction(1n)]);
  });
  it("a leading coefficient the second prime divides proves nothing there", () => {
    const multiple = BigInt(SECOND_COPRIMALITY_PRIME);
    assert.ok(!integersProvedCoprime([1n, multiple], [1n, multiple]));
  });
});

/** The subresultant sequence's first member after a and b, deg a = deg b + 1: prem(a, b) over 1. */
function subresultantMember(a: readonly bigint[], b: readonly bigint[]): bigint[] {
  return [...pseudoDivision(a, b).remainder];
}
