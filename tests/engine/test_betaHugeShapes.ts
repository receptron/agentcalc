// BETA.DIST, BETADIST and BETA.INV with shapes near the largest number. The generated checks put x far
// from the mean of huge shapes, where the CDF is its limit, and near the mean of integer shapes, where
// the density is compared with the exact one from BigInt factorials. Rerun with BETA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { betaCdf, betaDensity } from "../../src/engine/functions/distribution-families-math.ts";
import { logBeta } from "../../src/engine/functions/special-functions.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const TWO_OVER_SQRT_PI = 2 / Math.sqrt(Math.PI);

/** The beta(n, n) density at ½ to first order: 2√n/√π · (1 − 1/8n). */
const peak = (n: number): number => TWO_OVER_SQRT_PI * Math.sqrt(n) * (1 - 1 / (8 * n));

describe("ln B with shapes near the largest number", () => {
  it("is finite where ln Γ overflows, and 2q·ln ½ for equal shapes", () => {
    // ln B(q, q) ≈ 2q·ln ½ for a huge q; compared per unit of q, since 2q itself is past the largest number.
    assert.ok(Math.abs(logBeta(1e308, 1e308) / 1e308 - 2 * Math.log(0.5)) < 1e-15, String(logBeta(1e308, 1e308)));
    assert.ok(Number.isFinite(logBeta(6e307, 4e307)) && logBeta(6e307, 4e307) < 0);
  });

  it("is as before wherever it was finite", () => {
    assert.equal(logBeta(10, 10), -13.73622922703655);
    assert.equal(logBeta(1e100, 2e100), -1.9095425048844163e100);
    assert.equal(logBeta(1.7e308, 100), -70613.54948395325);
  });
});

describe("the beta distribution with huge shapes", () => {
  it("is the CDF's limit away from the mean, where it was #NUM!", () => {
    const cases: [string, number][] = [
      ["=BETA.DIST(0.3,1E200,2E200,TRUE)", 0],
      ["=BETA.DIST(0.4,1E200,2E200,TRUE)", 1],
      ["=BETA.DIST(0.5,1E200,3,TRUE)", 0],
      ["=BETA.DIST(0.5,3,1E200,TRUE)", 1],
      ["=BETADIST(0.5,1E200,1E308)", 1],
      ["=BETA.DIST(0.49,1E200,1E200,TRUE)", 0],
      ["=BETA.DIST(0.5,6E306,4E306,TRUE)", 0],
      ["=BETA.DIST(0.1,1E308,1E308,TRUE)", 0],
      ["=BETA.DIST(0.3,1E308,1E308,TRUE)", 0],
      ["=BETA.DIST(0.7,1E308,1E308,TRUE)", 1],
      ["=BETA.DIST(0.7,1.7E308,1E308,TRUE)", 1],
      ["=BETA.DIST(0.4,1.7E308,1.7E308,TRUE)", 0],
      ["=BETA.DIST(0.6,1.7E308,1.7E308,TRUE)", 1],
      ["=BINOM.DIST(4E307,1E308,0.5,TRUE)", 0],
      ["=BINOM.DIST(6E307,1E308,0.5,TRUE)", 1],
      ["=BINOM.DIST(0,1E308,0.5,TRUE)", 0],
    ];
    cases.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));
  });

  it("keeps #435's answers at the mean", () => {
    assert.equal(formulaValue("=BETA.DIST(0.5,1E200,1E200,TRUE)"), 0.5);
    assert.equal(formulaValue("=BETA.DIST(0.5,1E308,1E308,TRUE)"), 0.5);
  });

  it("is the density at the mean, where it was 0 or had lost digits", () => {
    [1e10, 1e12, 1e200].forEach((n) => {
      const density = Number(formulaValue(`=BETA.DIST(0.5,${n},${n},FALSE)`));
      assert.ok(Math.abs(density - peak(n)) <= 1e-13 * peak(n), `${n}: ${density} vs ${peak(n)}`);
    });
  });

  it("is the median and the tails in BETA.INV", () => {
    assert.ok(Math.abs(Number(formulaValue("=BETA.INV(0.5,1E200,1E200)")) - 0.5) < 1e-15);
    assert.ok(Math.abs(Number(formulaValue("=BETA.INV(0.5,1E200,1E308)")) - 1e-108) < 1e-120);
  });
});

const baseSeed = Number(process.env["BETA_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 120;
const LEAST_HUGE_EXPONENT = 20;
// Up to the largest double, 1.79E308, where ln B itself is past the largest number.
const MOST_HUGE_EXPONENT = Math.log10(Number.MAX_VALUE);
// A distance from the mean this many spreads out leaves a tail far below the smallest double.
const FAR_SPREADS = 1e3;
const LEAST_INTEGER_SHAPE = 120;
const MOST_INTEGER_SHAPE = 500;
const GRID = 1000;
const EXACT_TOLERANCE = 1e-13;
const BITS_KEPT = 80;

const hugeShape = (random: () => number): number => 10 ** (LEAST_HUGE_EXPONENT + random() * (MOST_HUGE_EXPONENT - LEAST_HUGE_EXPONENT));

const factorial = (n: number): bigint => Array.from({ length: Math.max(0, n - 1) }, (_, index) => BigInt(index + 2)).reduce((product, k) => product * k, 1n);

/** The exact beta density at x = p/q for integer shapes, as a double. */
function exactDensity(p: number, q: number, a: number, b: number): number {
  const numerator = BigInt(p) ** BigInt(a - 1) * BigInt(q - p) ** BigInt(b - 1) * factorial(a + b - 1);
  const denominator = BigInt(q) ** BigInt(a + b - 2) * factorial(a - 1) * factorial(b - 1);
  const shift = denominator.toString(2).length - numerator.toString(2).length + BITS_KEPT;
  const ratio = shift >= 0 ? (numerator << BigInt(shift)) / denominator : numerator / (denominator << BigInt(-shift));
  return Number(ratio) * 2 ** -shift;
}

describe(`huge and large shapes (seed ${baseSeed})`, () => {
  it("far from the mean the CDF is 0 below it and 1 above it, never #NUM!", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [a, b] = [hugeShape(random), hugeShape(random)];
      const mean = 1 / (1 + b / a);
      const spread = Math.sqrt((mean * (1 - mean)) / (a + b));
      const x = random();
      if (Math.abs(x - mean) < FAR_SPREADS * spread || x === 0) return;
      assert.equal(betaCdf(x, a, b), x < mean ? 0 : 1, `seed ${baseSeed}: x ${x}, a ${a}, b ${b}`);
      assert.ok(Number.isFinite(betaDensity(x, a, b)), `seed ${baseSeed}: density at x ${x}, a ${a}, b ${b}`);
    });
  });

  it("near the mean of integer shapes the density is the exact one", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES / 4 }).forEach(() => {
      const span = MOST_INTEGER_SHAPE - LEAST_INTEGER_SHAPE;
      const [a, b] = [LEAST_INTEGER_SHAPE + Math.floor(random() * span), LEAST_INTEGER_SHAPE + Math.floor(random() * span)];
      const p = Math.round((a / (a + b)) * GRID) + Math.floor(random() * 3) - 1;
      const expected = exactDensity(p, GRID, a, b);
      const density = betaDensity(p / GRID, a, b);
      assert.ok(Math.abs(density - expected) <= EXACT_TOLERANCE * expected, `seed ${baseSeed}: ${p}/${GRID}, a ${a}, b ${b}: ${density} vs ${expected}`);
    });
  });
});
