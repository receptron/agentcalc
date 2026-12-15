// The incomplete beta with a second shape near the largest double (#176): the continued fraction's coefficient products
// overflowed to Infinity / Infinity, and past the turning point its even coefficients, of order 1 / b², fell below the
// smallest double while still counting.
// Reference answers come from a positive series at high precision (tests/tools/generate_beta_huge_shape_reference.py).
// Generated cases print their seed; rerun one with BETA_HUGE_SHAPE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials } from "./seededRandom.ts";
import { evenCoefficient, oddCoefficient } from "../../src/engine/functions/beta-fraction-coefficients-math.ts";
import { betaFractionHugeFirstShape } from "../../src/engine/functions/beta-fraction-huge-shape-math.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// The front's exponent, a ln x + b ln(1 − x) − ln B(a, b), sums terms near 700 here; a few ulps of each.
const REFERENCE_TOLERANCE = 2e-12;
const FRACTION_TOLERANCE = 1e-14;
const TRIALS = 400;
const LARGEST = 1.7976931348623157e308;

interface HugeShapeCase {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  expected: number;
}

const isHugeShapeCase = (value: unknown): value is HugeShapeCase =>
  typeof value === "object" && value !== null && ["logX", "logComplement", "a", "b", "expected"].every((key) => typeof Reflect.get(value, key) === "number");

describe("the fraction's coefficients", () => {
  it("are main's products, operation for operation, where neither product overflows", () => {
    // Inputs where the product and ratio orders round differently, so only the product order passes.
    assert.equal(evenCoefficient(2, 0.1, 5, 7), 0.013888888888888888);
    assert.equal(oddCoefficient(1, 0.1, 2, 7), -0.15);
  });

  it("stay finite as ratios where the products overflow", () => {
    closeTo(oddCoefficient(1, 0.5, 1e200, 3), -0.5, 1e-15, "odd");
    assert.equal(evenCoefficient(1, 0.5, 1e200, 3), 0);
    closeTo(oddCoefficient(3, 1e-307, 2, 1e308), -((5 / 8) * (1e308 / 9)) * 1e-307, 1e-14, "odd, huge second shape");
  });

  it("are NaN for a NaN input", () => {
    assert.ok(Number.isNaN(oddCoefficient(1, Number.NaN, 1e200, 3)));
    assert.ok(Number.isNaN(evenCoefficient(1, 0.5, Number.NaN, 3)));
  });
});

describe("the fraction for a huge first shape", () => {
  // I_y(p, 1) = y^p and I_y(p, 2) = y^p (1 + p c), c = 1 − y, make the fraction 1 / c and (1 + p c) / (c² (p + 1)).
  it("is its closed form at q = 1 and q = 2", () => {
    [
      [1e308, 1e-307],
      [LARGEST, 3e-308],
      [1e200, 7e-200],
    ].forEach(([p = 1, c = 1]) => {
      closeTo(betaFractionHugeFirstShape(1 - c, c, p, 1), 1 / c, FRACTION_TOLERANCE, `p = ${p}, q = 1`);
      closeTo(betaFractionHugeFirstShape(1 - c, c, p, 2), (1 + p * c) / c / (c * (p + 1)), FRACTION_TOLERANCE, `p = ${p}, q = 2`);
    });
  });

  it("is NaN for a NaN shape", () => {
    assert.ok(Number.isNaN(betaFractionHugeFirstShape(1 - 1e-307, 1e-307, 1e308, Number.NaN)));
  });
});

describe("the incomplete beta with a huge second shape", () => {
  it("matches the reference fixture on both sides of the turning point", () => {
    referenceCases("beta-huge-shape-reference.json", isHugeShapeCase).forEach(({ logX, logComplement, a, b, expected }) => {
      closeTo(regularizedBetaFromLogs(logX, logComplement, a, b), expected, REFERENCE_TOLERANCE, `I(ln x = ${logX}; ${a}, ${b})`);
    });
  });

  it("answers the issue's examples, #NUM! before", () => {
    closeTo(Number(formulaValue("=BETA.DIST(1E-307,1,1E308,TRUE)")), 0.999954600070238, 1e-15, "b x = 10");
    closeTo(Number(formulaValue("=BETA.DIST(5E-308,1,1E308,TRUE)")), 0.993262053000915, 1e-15, "b x = 5");
    assert.equal(formulaValue("=BETA.DIST(1E-306,1,1E308,TRUE)"), 1);
    closeTo(Number(formulaValue("=BETA.DIST(1E-307,3,1E308,TRUE)")), 0.997230604284488, 1e-14, "a = 3");
  });

  it("keeps main's form with x below ½, where the regrouped levels would cancel: both shapes huge, an answer of +0", () => {
    assert.ok(
      Object.is(
        regularizedBetaFromLogs(Math.log(5.084182635724516e-27), Math.log1p(-5.084182635724516e-27), 1.7327479974113771e232, 1.6217210677159263e258),
        0,
      ),
    );
  });

  it("keeps main's answer exactly where its products stay finite, up to the square root of the largest double", () => {
    assert.equal(formulaValue("=BETA.DIST(2.0861E-150,1,1E150,TRUE)"), 0.8758295424881631);
    // The square root of the largest double squares to a finite number, so main's products still hold there.
    assert.equal(formulaValue("=BETA.DIST(1.51203E-154,1,2^512*(1-2^(-53)),TRUE)"), 0.8683094968340811);
    const firstOverflowing = 2 ** 512;
    const x = 1.51203e-154;
    closeTo(
      regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), 1, firstOverflowing),
      -Math.expm1(firstOverflowing * Math.log1p(-x)),
      REFERENCE_TOLERANCE,
      "2^512",
    );
  });

  it("is unchanged below the turning point where the products stay finite", () => {
    closeTo(regularizedBetaFromLogs(Math.log(1e-300), Math.log1p(-1e-300), 3, 1e300), 0.0803013970713942, REFERENCE_TOLERANCE, "a = 3");
  });
});

const baseSeed = Number(process.env["BETA_HUGE_SHAPE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated huge second shapes (seed ${baseSeed}; rerun with BETA_HUGE_SHAPE_SEED=${baseSeed})`, () => {
  // I_x(1, b) = 1 − (1 − x)^b and I_x(2, b) = 1 − (1 − x)^b (1 + b x), here with b x from 1 to 100.
  it("I_x(1, b) and I_x(2, b) are their closed forms", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const b = 10 ** (150 + 158 * random());
      const x = 10 ** (2 * random()) / b;
      const logStay = b * Math.log1p(-x);
      const label = `seed ${baseSeed}: b = ${b}, x = ${x}`;
      closeTo(regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), 1, b), -Math.expm1(logStay), REFERENCE_TOLERANCE, `${label}, a = 1`);
      closeTo(regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), 2, b), 1 - Math.exp(logStay) * (1 + b * x), REFERENCE_TOLERANCE, `${label}, a = 2`);
    });
  });
});
