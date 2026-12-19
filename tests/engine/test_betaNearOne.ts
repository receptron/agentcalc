// The incomplete beta's continued fraction with x near 1 and a large first shape (#179): every 1 + (odd coefficient)
// cancels down to about 1 − x there, so where that loses more than the front's own rounding it is taken from 1 − x instead.
// Reference answers come from mpmath (tests/tools/generate_beta_near_one_reference.py) and from exact binomial sums.
// Generated cases print their seed; rerun one with BETA_NEAR_ONE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { betaFractionNearOne, oddLevelFromComplement, takesFractionFromComplement } from "../../src/engine/functions/beta-fraction-near-one-math.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// mpmath's answers at the doubles passed; the engine's own rounding of a·ln x and ln B(a, b) is well inside it.
const REFERENCE_TOLERANCE = 2e-13;
// The closed forms' own exp(a ln x) carries a·ln x's rounding, a few hundred ulps of the exponent at most.
const CLOSED_FORM_TOLERANCE = 1e-12;
// The exact sums against the engine: the fraction's own error, plus the front exp(a ln x + b ln(1 − x) − ln B(a, b)),
// whose exponent carries a few ulps of its largest term, so the relative error grows with a·|ln x| and b·|ln(1 − x)|.
const EXACT_TOLERANCE = 2e-13;
const EXPONENT_ULPS = 4;
// Moderate shapes off the near-one route: the front's rounding, a few ulps of the answer whichever form it takes.
const MODERATE_SUM_TOLERANCE = 8 * Number.EPSILON;
const exactTolerance = (a: number, b: number, x: number): number =>
  EXACT_TOLERANCE + EXPONENT_ULPS * Number.EPSILON * (a * Math.abs(Math.log(x)) + b * Math.abs(Math.log1p(-x)));
const TRIALS = 400;
const DYADIC_BITS = 30;
const DYADIC = 2 ** DYADIC_BITS;
// x = j / 2^30 with j drawn towards 2^30: a power of a uniform draw, so many land where the usual form cancels.
const DYADIC_LEAN = 6;
const MAX_WHOLE_FIRST_SHAPE = 2000;
const MAX_WHOLE_SECOND_SHAPE = 40;
// Bits kept past the quotient's own when the exact sum is turned into a double.
const QUOTIENT_BITS = 64;
const SMALLEST_NORMAL = 2.2250738585072014e-308;

const choose = (n: number, k: number): bigint =>
  Array.from({ length: Math.min(k, n - k) }, (_, i) => i).reduce((product, i) => (product * BigInt(n - i)) / BigInt(i + 1), 1n);

/** I_(j/2^30)(a, b) at whole shapes, exactly: P(at least a successes in a + b − 1 trials), turned into a double. */
function exactBeta(j: number, a: number, b: number): number {
  const n = a + b - 1;
  const ks = Array.from({ length: b }, (_, i) => a + i);
  const numerator = ks.reduce((sum, k) => sum + choose(n, k) * BigInt(j) ** BigInt(k) * BigInt(DYADIC - j) ** BigInt(n - k), 0n);
  if (numerator === 0n) return 0;
  const denominator = BigInt(DYADIC) ** BigInt(n);
  const shift = denominator.toString(2).length - numerator.toString(2).length + QUOTIENT_BITS;
  // Halved so neither power of two overflows: past the normal range, a single 2^shift is Infinity.
  const half = Math.floor(shift / 2);
  return Number((numerator << BigInt(shift)) / denominator) / 2 ** half / 2 ** (shift - half);
}

interface NearOneCase {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  expected: number;
}

const isNearOneCase = (value: unknown): value is NearOneCase =>
  typeof value === "object" && value !== null && ["logX", "logComplement", "a", "b", "expected"].every((key) => typeof Reflect.get(value, key) === "number");

describe("1 + (an odd coefficient) from 1 − x", () => {
  it("is 1 + the coefficient where nothing cancels", () => {
    // a = 3, b = 2, x = ¾: 1 − 4·6·¾ / (5·6) and, at m = 0, 1 − 5·¾ / 4.
    closeTo(oddLevelFromComplement(1, 0.25, 3, 2), 0.4, 1e-15, "m = 1");
    closeTo(oddLevelFromComplement(0, 0.25, 3, 2), 0.0625, 1e-15, "m = 0");
  });

  it("keeps the first denominator that 1 − (a + b) x / (a + 1) cancels to 1 − x", () => {
    const a = 2e16;
    const complement = 2 ** -51;
    assert.equal(1 - (a * (1 - complement)) / (a + 1), complement);
    // ((a + b)(1 − x) + 1 − b) / (a + 1) at b = 1e-300.
    closeTo(oddLevelFromComplement(0, complement, a, 1e-300), 4.94089209850063e-16, 1e-14, "first denominator");
  });

  it("is (1 − b) / (a + 1) at x = 1, and NaN for a NaN complement", () => {
    assert.equal(oddLevelFromComplement(0, 0, 4, 0.5), 0.5 / 5);
    assert.ok(Number.isNaN(oddLevelFromComplement(2, Number.NaN, 4, 0.5)));
  });
});

describe("the fraction from 1 − x", () => {
  // I_x(a, 1) = x^a and I_x(a, 2) = x^a (1 + a y), y = 1 − x, make the fraction 1 / y and (1 + a y) / (y² (a + 1)).
  it("is its closed form at b = 1 and b = 2, where the usual form cancels", () => {
    [
      [1e10, 1e-9],
      [2e16, 2 ** -51],
      [1e5, 3e-4],
    ].forEach(([a = 1, y = 1]) => {
      closeTo(betaFractionNearOne(1 - y, y, a, 1), 1 / y, 1e-14, `a = ${a}, b = 1`);
      closeTo(betaFractionNearOne(1 - y, y, a, 2), (1 + a * y) / (y * y * (a + 1)), 1e-14, `a = ${a}, b = 2`);
    });
  });

  it("is NaN for a NaN shape", () => {
    assert.ok(Number.isNaN(betaFractionNearOne(0.9, 0.1, Number.NaN, 0.5)));
  });
});

describe("where the fraction is taken from 1 − x", () => {
  it("is where the usual first denominator cancels badly", () => {
    assert.ok(takesFractionFromComplement(1 - 2 ** -51, 2 ** -51, 2e16, 1e-300));
    assert.ok(takesFractionFromComplement(1 - 1e-9, 1e-9, 1e10, 2));
  });

  it("is not where the usual form loses little, x is below ½, the complement's terms are the larger, or a shape is NaN", () => {
    assert.ok(!takesFractionFromComplement(0.61328125, 0.38671875, 54, 30));
    assert.ok(!takesFractionFromComplement(0.3, 0.7, 2, 50));
    // Just below the turning point (a + 1) / (a + b + 2) with b close to a: (a + b)(1 − x) + b − 1 exceeds (a + b) x.
    assert.ok(!takesFractionFromComplement(0.5025, 0.4975, 1000, 990));
    // Each half alone: the usual form cancels badly but b is as large as a; the complement's terms are smaller but little cancels.
    assert.ok(!takesFractionFromComplement(0.5, 0.5, 1e6, 1e6));
    assert.ok(!takesFractionFromComplement(0.9, 0.1, 10, 1));
    assert.ok(!takesFractionFromComplement(0.99, 0.01, Number.NaN, 1));
  });

  it("leaves moderate shapes on the usual form's answers (exact binomial sums, to the front's own few ulps)", () => {
    const exactSums: ReadonlyArray<readonly [string, number]> = [
      ["=BETA.DIST(0.61328125,54,30,TRUE)", 0.2811483936844184],
      ["=BINOM.DIST(29,83,0.38671875,TRUE)", 0.2811483936844184],
      ["=BETA.DIST(0.38671875,30,54,TRUE)", 0.7188516063155816],
    ];
    exactSums.forEach(([formula, exact]) => {
      const value = formulaValue(formula);
      assert.equal(typeof value, "number", formula);
      closeTo(Number(value), exact, MODERATE_SUM_TOLERANCE, formula);
    });
  });
});

describe("x near 1 with a large first shape (fixtures/beta-near-one-reference.json)", () => {
  it("matches mpmath on either side of the turning point", () => {
    referenceCases("beta-near-one-reference.json", isNearOneCase).forEach(({ logX, logComplement, a, b, expected }) => {
      const answer = regularizedBetaFromLogs(logX, logComplement, a, b);
      if (expected === 0) assert.equal(answer, 0, `I(ln x = ${logX}; ${a}, ${b})`);
      else closeTo(answer, expected, REFERENCE_TOLERANCE, `I(ln x = ${logX}; ${a}, ${b})`);
    });
  });

  it("answers the issue's example, far off before", () => {
    closeTo(regularizedBetaFromLogs(Math.log(1 - 2 ** -51), Math.log(2 ** -51), 2e16, 1e-300), 1.41796829536625e-305, 1e-13, "#179");
  });

  it("rounds the issue's subnormal example to 0, the nearest double to under half the smallest", () => {
    assert.equal(formulaValue("=BETA.DIST(1-2^(-51),2E16,1.587E-319,TRUE)"), 0);
  });

  it("gives the t, F and beta tails that reach it on a sheet (mpmath, scipy)", () => {
    closeTo(Number(formulaValue("=T.DIST.RT(5,1E7)")), 2.86656403750427e-7, 1e-13, "T.DIST.RT");
    closeTo(Number(formulaValue("=F.DIST.RT(30,1,1E10)")), 4.32046316143356e-8, 1e-13, "F.DIST.RT");
    closeTo(Number(formulaValue("=BETA.DIST(1-1E-12,1E13,0.5,TRUE)")), 7.7460084787561e-6, 1e-13, "BETA.DIST");
  });
});

const baseSeed = Number(process.env["BETA_NEAR_ONE_SEED"] ?? Date.now() % 1_000_000);

/** A first shape from 1e4 to 1e17 and 1 − x from 10 to 500 over it: below the turning point, past the series' reach. */
function drawNearOne(random: Random): { a: number; complement: number } {
  const a = 10 ** (4 + 13 * random());
  return { a, complement: (10 * 50 ** random()) / a };
}

describe(`generated x near 1 (seed ${baseSeed}; rerun with BETA_NEAR_ONE_SEED=${baseSeed})`, () => {
  it("I_x(a, 1) = x^a and I_x(a, 2) = x^a (1 + a (1 − x))", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { a, complement } = drawNearOne(random);
      const logX = Math.log1p(-complement);
      const power = Math.exp(a * logX);
      const label = `seed ${baseSeed}: a = ${a}, 1 − x = ${complement}`;
      closeTo(regularizedBetaFromLogs(logX, Math.log(complement), a, 1), power, CLOSED_FORM_TOLERANCE, `${label}, b = 1`);
      closeTo(regularizedBetaFromLogs(logX, Math.log(complement), a, 2), power * (1 + a * complement), CLOSED_FORM_TOLERANCE, `${label}, b = 2`);
    });
  });

  it("matches exact binomial sums at whole shapes, x a dyadic fraction leaning towards 1, on either side", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = 1 + Math.floor(MAX_WHOLE_FIRST_SHAPE * random() ** 2);
      const b = 1 + Math.floor(MAX_WHOLE_SECOND_SHAPE * random());
      const numerator = DYADIC - 1 - Math.floor((DYADIC / 2) * random() ** DYADIC_LEAN);
      const x = numerator / DYADIC;
      const expected = exactBeta(numerator, a, b);
      const answer = regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), a, b);
      // Below the normal range only absolute closeness holds: the front there keeps fewer bits than a double.
      if (expected < SMALLEST_NORMAL)
        assert.ok(Math.abs(answer - expected) <= EXACT_TOLERANCE * SMALLEST_NORMAL, `seed ${baseSeed}: a = ${a}, b = ${b}: ${answer} vs ${expected}`);
      else closeTo(answer, expected, exactTolerance(a, b, x), `seed ${baseSeed}: a = ${a}, b = ${b}, x = ${numerator} / 2^${DYADIC_BITS}`);
    });
  });
});
