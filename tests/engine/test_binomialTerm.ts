// The binomial, negative binomial, hypergeometric and Poisson terms (#339), computed by the saddle
// point so that they keep their digits for any trial count and never answer NaN.
// The references are exact: Python's integer binomials and Fractions of the double p, e.g.
//   float(comb(n, x) * Fraction(p)**x * (1 - Fraction(p))**(n - x))
// and, for Poisson, Decimal at 60 digits. Rerun the generated checks with BINOMIAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { binomialTerm, binomialTermOfSides, deviance, poissonTerm } from "../../src/engine/functions/binomialTerm.ts";
import { binomialQuantile, hypergeometricPmf, negativeBinomialPmf } from "../../src/engine/functions/distribution-families-math.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const RELATIVE = 1e-13;
const SMALLEST_NORMAL = 2.2250738585072014e-308;

function assertClose(actual: number, expected: number, label: string, relative = RELATIVE): void {
  const error = expected === 0 ? Math.abs(actual) : Math.abs(actual - expected) / Math.abs(expected);
  assert.ok(error <= relative, `${label}: ${actual} vs ${expected} (relative ${error})`);
}

describe("exact references", () => {
  it("binomial", () => {
    const cases: [number, number, number, number][] = [
      [0, 10, 0.3, 0.028247524900000005],
      [3, 10, 0.3, 0.266827932],
      [10, 10, 0.3, 5.9048999999999975e-6],
      [1, 1000, 1e-3, 0.36806348825922325],
      [500, 1000, 0.5, 0.0252250181783608],
      [4255, 8710, 0.5, 0.0008604259605013514],
      [250000, 500000, 0.5, 0.00112837860290607],
      [125000, 500000, 0.25, 0.0013029390907292144],
      [0, 1000, 0.999, 0],
      [7, 20, 0.999, 7.697898520951247e-35],
    ];
    cases.forEach(([x, n, p, expected]) => assertClose(binomialTerm(x, n, p, 1 - p), expected, `B(${x}; ${n}, ${p})`));
  });

  it("negative binomial, hypergeometric and Poisson", () => {
    assertClose(negativeBinomialPmf(0, 1, 0.5), 0.5, "NB(0; 1, 0.5)");
    assertClose(negativeBinomialPmf(10, 5, 0.25), 0.05504866037517786, "NB(10; 5, 0.25)");
    assertClose(negativeBinomialPmf(6775, 81, 0.00021472930908203125), 1.1918250446341183e-110, "NB(6775; 81, p)");
    assertClose(negativeBinomialPmf(100000, 100000, 0.5), 0.0008920609429995099, "NB(1e5; 1e5, 0.5)");
    assertClose(hypergeometricPmf(1, { sampleSize: 4, successes: 8, population: 20 }), 0.3632610939112487, "H(1; 4, 8, 20)");
    assertClose(hypergeometricPmf(3384, { sampleSize: 6207, successes: 5852, population: 10372 }), 1.8214688905638075e-7, "H(3384; …)");
    assertClose(hypergeometricPmf(50000, { sampleSize: 100000, successes: 100000, population: 200000 }), 0.0035682348513997606, "H(5e4; …)");
    // The two numerator terms are near 1e-165 each, so their product alone would underflow.
    assert.ok(hypergeometricPmf(2500000950000000, { sampleSize: 5e15, successes: 5e15, population: 1e16 }) > 0);
    assertClose(poissonTerm(0, 2), 0.1353352832366127, "P(0; 2)");
    assertClose(poissonTerm(2, 5), 0.08422433748856833, "P(2; 5)");
    assertClose(poissonTerm(5763, 6731), 8.476307918608236e-35, "P(5763; 6731)");
    assertClose(poissonTerm(100000, 100000), 0.0012615652097053005, "P(1e5; 1e5)");
  });

  it("the deviance is 0 at the mean and positive away from it", () => {
    assert.equal(deviance(5, 5), 0);
    assert.ok(deviance(4, 5) > 0 && deviance(6, 5) > 0);
  });
});

describe("a trial count past what ln Γ can hold", () => {
  it("answers a number or #NUM!, never NaN", () => {
    assert.equal(formulaValue("=BINOM.DIST(0,1E308,0.5,FALSE)"), 0);
    assert.equal(formulaValue("=BINOM.DIST(1E308,1E308,0.5,FALSE)"), 0);
    // P(X ≤ 0) = ½^1e308, below the smallest double.
    assert.equal(formulaValue("=BINOM.DIST(0,1E308,0.5,TRUE)"), 0);
    assert.equal(formulaValue("=BINOM.DIST.RANGE(1E308,0.5,0,3)"), 0);
    // f = s = 1e308 at p = ½: ½ · C(2s, s) / 4ˢ ≈ ½ / √(π s), though 2s is past the largest double.
    assertClose(Number(formulaValue("=NEGBINOM.DIST(1E308,1E308,0.5,FALSE)")), 0.5 / Math.sqrt(Math.PI * 1e308), "NEGBINOM at 1e308");
    assertClose(Number(formulaValue("=POISSON.DIST(1E308,1E308,FALSE)")), 1 / Math.sqrt(2 * Math.PI * 1e300) / 1e4, "POISSON at 1e308");
  });

  it("keeps the digits of the middle term, √(2 / πn) to first order", () => {
    const n = 1e16;
    assertClose(Number(formulaValue(`=BINOM.DIST(${n / 2},${n},0.5,FALSE)`)), Math.sqrt(2 / (Math.PI * n)) * (1 - 1 / (4 * n)), "middle of 1e16");
  });

  it("keeps a probability near the smallest double", () => {
    // One event at a mean of 1e-320: λ e^(−λ) = λ, and so for one success in two trials, 2p.
    const SUBNORMAL = 1e-3;
    assertClose(Number(formulaValue("=POISSON.DIST(1,1E-320,FALSE)")), 1e-320, "POISSON", SUBNORMAL);
    assertClose(Number(formulaValue("=BINOM.DIST(1,2,1E-320,FALSE)")), 2e-320, "BINOM", SUBNORMAL);
    assertClose(Number(formulaValue("=NEGBINOM.DIST(1,1,1E-320,FALSE)")), 1e-320, "NEGBINOM", SUBNORMAL);
  });

  it("keeps a failure count lost in the rounding of the total", () => {
    // 1E308 + 1 rounds to 1E308, so the total alone would read as no failures.
    assert.equal(negativeBinomialPmf(1, 1e308, 1), 0);
    assert.equal(negativeBinomialPmf(0, 1e308, 1), 1);
    // s pˢ q with λ = s q: λ e^(−λ) to first order in q.
    const lambda = 1e17 * (1 - 0.9999999999999999);
    // p in a cell: a literal keeps only 15 of its digits.
    assertClose(Number(valueBelow([[0.9999999999999999]], "=NEGBINOM.DIST(1,1E17,A1,FALSE)")), lambda * Math.exp(-lambda), "1 failure beside 1e17", 1e-9);
  });

  it("BINOM.INV stops where a double skips integers", () => {
    // The search ends, at the median n/2, though a double there no longer holds every integer.
    assertClose(Number(formulaValue("=BINOM.INV(1E308,0.5,0.5)")), 5e307, "median of 1e308 trials");
    assert.equal(typeof formulaValue("=BINOM.INV(1E17,0.5,0.5)"), "number");
    assert.equal(binomialQuantile(1e308, 1, 0.5), 1e308);
    assert.equal(binomialQuantile(1e308, 0, 0.5), 0);
  });
});

/** Far in a tail the exponent itself is large, and a few ulps of it are the term's error: compared as logs. */
function assertCloseInLogs(actual: number, expected: number, label: string): void {
  const [logActual, logExpected] = [Math.log(actual), Math.log(expected)];
  assert.ok(Math.abs(logActual - logExpected) <= RELATIVE * Math.max(1, Math.abs(logExpected)), `${label}: ${actual} vs ${expected}`);
}

const baseSeed = Number(process.env["BINOMIAL_SEED"] ?? Date.now() % 1_000_000);

describe(`generated binomial terms (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const cases = Array.from({ length: 60 }, () => ({ n: 1 + Math.floor(random() * 3000), p: random() }));

  it("sum to 1 over every x", () => {
    cases.forEach(({ n, p }) => {
      const total = Array.from({ length: n + 1 }, (_, x) => binomialTerm(x, n, p, 1 - p)).reduce((sum, term) => sum + term, 0);
      assert.ok(Math.abs(total - 1) < 1e-12, `seed ${baseSeed}: n=${n} p=${p} sums to ${total}`);
    });
  });

  it("taken from their two sides, as past the largest trial count, match the term", () => {
    cases.forEach(({ n, p }) => {
      const x = 1 + Math.floor(random() * Math.max(1, n - 1));
      const term = binomialTerm(x, n, p, 1 - p);
      if (x >= n || term < SMALLEST_NORMAL) return;
      assertCloseInLogs(binomialTermOfSides(x, n - x, p, 1 - p), term, `seed ${baseSeed}: sides x=${x} n=${n} p=${p}`);
    });
  });

  it("are symmetric in x ↔ n − x with p ↔ q, and step by (n − x) p / ((x + 1) q)", () => {
    cases.forEach(({ n, p }) => {
      const x = Math.floor(random() * n);
      const label = `seed ${baseSeed}: x=${x} n=${n} p=${p}`;
      const term = binomialTerm(x, n, p, 1 - p);
      const next = binomialTerm(x + 1, n, p, 1 - p);
      // A subnormal keeps fewer digits than a double carries, so it is no measure of the term's accuracy.
      if (Math.min(term, next) < SMALLEST_NORMAL) return;
      assertCloseInLogs(binomialTerm(n - x, n, 1 - p, p), term, `${label} symmetry`);
      assertCloseInLogs(next, (term * ((n - x) * p)) / ((x + 1) * (1 - p)), `${label} step`);
    });
  });
});
