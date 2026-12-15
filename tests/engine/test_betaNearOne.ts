// The incomplete beta's continued fraction with x near 1 and a large first shape (#179): every 1 + (odd coefficient)
// cancels down to about 1 − x there, so it is taken from 1 − x instead.
// Reference answers come from mpmath (tests/tools/generate_beta_near_one_reference.py).
// Generated cases print their seed; rerun one with BETA_NEAR_ONE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { betaFractionNearOne, oddLevelFromComplement } from "../../src/engine/functions/beta-fraction-near-one-math.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// mpmath's answers at the doubles passed; the engine's own rounding of a·ln x and ln B(a, b) is well inside it.
const REFERENCE_TOLERANCE = 2e-13;
// The closed forms' own exp(a ln x) carries a·ln x's rounding, a few hundred ulps of the exponent at most.
const CLOSED_FORM_TOLERANCE = 1e-12;
const SYMMETRY_TOLERANCE = 1e-14;
const TRIALS = 400;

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
  it("is finite at x = 1 and NaN for a NaN shape", () => {
    assert.ok(Number.isFinite(betaFractionNearOne(1, 0, 5, 0.5)));
    assert.ok(Number.isNaN(betaFractionNearOne(0.9, 0.1, Number.NaN, 0.5)));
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

  it("answers the issue's example, a tenth off before", () => {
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

  it("I_x(a, b) + I_(1−x)(b, a) = 1 at moderate shapes, the two sides taking the fraction from 1 − x and from x", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = 1 + 49 * random();
      const b = 0.1 + 4.9 * random();
      const x = 0.5 + ((a + 1) / (a + b + 2) - 0.5) * random();
      const logX = Math.log(x);
      const logComplement = Math.log1p(-x);
      const sum = regularizedBetaFromLogs(logX, logComplement, a, b) + regularizedBetaFromLogs(logComplement, logX, b, a);
      assert.ok(Math.abs(sum - 1) <= SYMMETRY_TOLERANCE, `seed ${baseSeed}: a = ${a}, b = ${b}, x = ${x}: ${sum}`);
    });
  });
});
