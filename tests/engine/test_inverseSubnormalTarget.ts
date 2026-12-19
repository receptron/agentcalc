// The inverse distributions at a subnormal target probability (#183). Below the smallest normal double a tail within
// half a unit of the target rounds onto it, so an inverse that compared the two as doubles was decided by that rounding;
// both are now compared a power of 2 higher, the tail scaled before its last rounding.
// References come from mpmath (tests/tools/generate_inverse_subnormal_target_reference.py); the generated cases check
// closed forms and, for BINOM.INV, the exact cumulative in integers. Rerun one with INVERSE_SUBNORMAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo } from "./closeness.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import {
  binomialQuantile,
  betaQuantile,
  betaUpperQuantile,
  chiSquareUpperQuantile,
  fUpperQuantile,
  gammaQuantile,
  gammaUpperQuantile,
} from "../../src/engine/functions/distribution-families-math.ts";
import { cappedStudentUpperQuantile, studentQuantile, studentTwoTailQuantile, studentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { bracketMidpoint, doubledBracketTop } from "../../src/engine/functions/doubling-bracket-math.ts";
import { SUBNORMAL_TARGET_SCALE, scaledExp, targetScale } from "../../src/engine/functions/subnormal-target-math.ts";
import { predictionModel, predictionRow } from "../../src/engine/functions/ols-prediction-math.ts";
import { quantilePredictionRow } from "../../src/engine/functions/quantreg-math.ts";
import { dunnettCritical, loadingsOf } from "../../src/engine/functions/dunnett-tail-math.ts";
import { tTestPower, type TestDesign } from "../../src/engine/functions/power-analysis-math.ts";
import { solvePower } from "../../src/engine/functions/power-solve-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { binomialCdf } from "../../src/engine/functions/distribution-families-math.ts";
import { studentReach, twoTailCritical, upperCritical } from "../../src/engine/functions/student-reach-math.ts";
import { inference } from "../../src/engine/functions/ols-math.ts";
import { testedRow } from "../../src/engine/functions/tested-coefficients-math.ts";

const RELATIVE_TOLERANCE = 1e-12;
const TRIALS = 300;
// A whole number of smallest doubles up to this is itself a double, so it is the exponential's exact value.
const MAX_UNITS = 2 ** 40;
const SMALLEST_NORMAL = 2 ** -1022;
const baseSeed = Number(process.env["INVERSE_SUBNORMAL_SEED"] ?? Date.now() % 1_000_000);

const logUniform = (random: Random, low: number, high: number): number => Math.exp(Math.log(low) + random() * (Math.log(high) - Math.log(low)));
/** A subnormal double, spread evenly over its logarithm. */
const subnormal = (random: Random): number => Math.max(Number.MIN_VALUE, logUniform(random, Number.MIN_VALUE, SMALLEST_NORMAL));

const assertClose = (actual: unknown, expected: number, label: string): void => {
  assert.equal(typeof actual, "number", `${label}: ${String(actual)}`);
  closeTo(Number(actual), expected, RELATIVE_TOLERANCE, label);
};

describe("the issue's examples", () => {
  it("answers 1 where the exact chance of no successes is half the smallest double", () => {
    assert.equal(formulaValue("=BINOM.INV(64,0.9999912157575701,5E-324)"), 1);
    assert.equal(formulaValue("=BINOM.INV(64,0.9999912157575701,1E-300)"), 4);
  });

  it("answers 1 − (1 − p)^(1/b) for a beta whose first shape is 1", () => {
    assertClose(formulaValue("=BETA.INV(5E-324,1,5E-324)"), 0.6321205588285577, "subnormal target");
    assertClose(formulaValue("=BETA.INV(1E-300,1,1E-300)"), 0.6321205588285577, "normal target");
  });
});

// From the generator; each route a subnormal tail can come from at least once.
const REFERENCES: [string, number][] = [
  ["=BINOM.INV(2000,0.5,1E-320)", 202],
  ["=BETA.INV(1E-320,2,0.5)", 1.6329840719228775e-160],
  ["=BETA.INV(5E-324,2,200)", 1.5678131390606397e-164],
  ["=BETA.INV(5E-324,1E6,1E6)", 0.48640223184233533],
  ["=GAMMA.INV(1E-315,2,3)", 1.3416407854813564e-157],
  ["=GAMMA.INV(5E-324,1E7,1)", 9878847.797882551],
  ["=CHISQ.INV(5E-324,4000)", 1466.3896440438762],
  ["=CHISQ.INV.RT(5E-324,3)", 1495.7402734591208],
  ["=CHISQ.INV.RT(2E-320,4000)", 8457.78071800532],
  ["=F.INV(5E-324,10,4)", 6.097989505625035e-66],
  ["=F.INV.RT(5E-324,2,3)", 5.170923996658113e215],
  ["=F.INV.RT(5E-324,2E6,2E6)", 1.0559116190982951],
  ["=T.INV(5E-324,3)", -6.065761977939858e107],
  ["=T.INV.2T(5E-324,3)", 7.642381199658389e107],
  ["=T.INV(5E-324,1E9)", -38.46741985722125],
  ["=CONFIDENCE.T(5E-324,1,4)", 3.8211905998291944e107],
  ["=CONFIDENCE.T(5E-309,1.5,2)", 1.3504744742356592e308],
  ["=CONFIDENCE.T(7.082630066517E-309,2,2)", 1.2711610061541044e308],
  ["=CONFIDENCE.NORM(5E-324,1,4)", 19.24270416778367],
  ["=CONFIDENCE.NORM(3E-323,1,1)", 38.43885473456996],
  ["=CONFIDENCE.NORM(2.5E-323,1,1)", 38.443594396971974],
  ["=CONFIDENCE.NORM(1.5E-323,1,1)", 38.45687080043705],
  ["=CONFIDENCE.NORM(0.05,1E308,100)", 1.9599639845400541e307],
  ["=CONFIDENCE.NORM(0.05,9.1E307,4)", 8.917836129657246e307],
  ["=CONFIDENCE.NORM(0.05,9.2E307,4)", 9.01583432888425e307],
  ["=T.INV.2T(5E-309,1)", 1.2732395447351628e308],
  ["=T.INV(2.5E-309,1)", -1.2732395447351616e308],
  ["=F.INV.RT(2.5808940873338433E-308,12,2)", 3.8746262580384977e307],
  ["=GAMMA.INV(0.8,1,8E307)", 1.2875503299472804e308],
  ["=NORM.INV(0.01,1E308,1E308)", -1.326347874040841e308],
  ["=NORM.INV(0.99,-1E308,1E308)", 1.3263478740408408e308],
  ['=DIST("norm",0.01,{1E308,1E308},"ppf")', -1.326347874040841e308],
  ["=NORM.INV(0.99,-1E300,7.72753359427600E307)", 1.797693124862315e308],
  ["=NORM.INV(0.99,-1E300,7.72753359427601E307)", 1.7976931248623173e308],
  ['=DIST("truncnorm",1,{0,1.996,-1.79769313486231E308,9.00647863157473E307},"ppf")', 6.187098560069665e293],
];

describe("against mpmath at subnormal targets", () => {
  REFERENCES.forEach(([formula, expected]) => {
    it(formula, () => assertClose(formulaValue(formula), expected, formula));
  });

  it("inverts the upper tails no Excel name reaches with a subnormal target", () => {
    assertClose(gammaUpperQuantile(Number.MIN_VALUE, 1, 1), 744.4400719213812, "gamma");
    assertClose(betaUpperQuantile(Number.MIN_VALUE, 2 * Number.MIN_VALUE, 1), 0.6065306597126334, "beta");
  });

  it("answers #NUM! where the quantile is past the largest double", () => {
    // cot(π·p/2) and 1/p − 1 at the smallest double.
    ["=T.INV.2T(5E-324,1)", "=F.INV.RT(5E-324,2,2)"].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
  });
});

describe("a quantile's bracket", () => {
  const belowRootAt =
    (root: number) =>
    (x: number): boolean =>
      x < root;

  it("doubles from the start until it passes the root", () => {
    assert.equal(doubledBracketTop(1, belowRootAt(10)), 16);
    assert.equal(doubledBracketTop(4, belowRootAt(3)), 4);
    assert.equal(
      doubledBracketTop(1, () => false),
      1,
    );
  });

  it("tries the largest double last, and has no top for a root past it", () => {
    assert.equal(doubledBracketTop(1, belowRootAt(1.5e308)), Number.MAX_VALUE);
    assert.ok(Number.isNaN(doubledBracketTop(1, belowRootAt(Number.POSITIVE_INFINITY))));
  });

  it("halves before adding where the sum would overflow", () => {
    assert.equal(bracketMidpoint(1, 3), 2);
    assert.equal(bracketMidpoint(Number.MAX_VALUE, Number.MAX_VALUE), Number.MAX_VALUE);
    assert.equal(bracketMidpoint(0, Number.MAX_VALUE), Number.MAX_VALUE / 2);
  });

  it("has no quantile for a target that rounded to 0", () => {
    assert.ok(Number.isNaN(studentUpperQuantile(0, 3)));
  });
});

describe("BINOM.INV's tie tolerance at a subnormal target", () => {
  // At n = 1033 and p = ½ the chance of no successes is exactly 2^−1033.
  const answerAt = (alpha: number): number => binomialQuantile(1033, 0.5, alpha);
  const exact = 2 ** -1033;

  it("counts a target within the tolerance above the cumulative as reached", () => {
    assert.equal(answerAt(exact - Number.MIN_VALUE), 0);
    assert.equal(answerAt(exact), 0);
    assert.equal(answerAt(exact + Number.MIN_VALUE), 0);
  });

  it("does not count one past the tolerance", () => {
    assert.equal(answerAt(exact * (1 + 2 ** -30)), 1);
  });
});

describe("the target's scale", () => {
  it("is 1 for a normal target and lifts a subnormal one into the normal doubles", () => {
    [SMALLEST_NORMAL, 0.5, 1, -SMALLEST_NORMAL].forEach((target) => assert.equal(targetScale(target), 1, String(target)));
    [Number.MIN_VALUE, SMALLEST_NORMAL / 2, 0, -Number.MIN_VALUE].forEach((target) =>
      assert.equal(targetScale(target), SUBNORMAL_TARGET_SCALE, String(target)),
    );
    assert.ok(Number.MIN_VALUE * SUBNORMAL_TARGET_SCALE >= SMALLEST_NORMAL);
  });

  it("is applied before a subnormal exponential is rounded, and exactly elsewhere", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const normalLog = Math.log(SMALLEST_NORMAL) * random();
      assert.equal(scaledExp(normalLog, 1), Math.exp(normalLog));
      assert.equal(scaledExp(normalLog, SUBNORMAL_TARGET_SCALE), Math.exp(normalLog) * SUBNORMAL_TARGET_SCALE);
      const units = 1 + Math.floor(random() * MAX_UNITS);
      const logValue = Math.log(units) + Math.log(Number.MIN_VALUE);
      closeTo(
        scaledExp(logValue, SUBNORMAL_TARGET_SCALE),
        units * Number.MIN_VALUE * SUBNORMAL_TARGET_SCALE,
        RELATIVE_TOLERANCE,
        `seed ${baseSeed}: ${units} units`,
      );
    });
  });

  it("keeps a fraction of the smallest double", () => {
    const half = scaledExp(Math.log(Number.MIN_VALUE) - Math.LN2, SUBNORMAL_TARGET_SCALE);
    closeTo(half, (Number.MIN_VALUE * SUBNORMAL_TARGET_SCALE) / 2, RELATIVE_TOLERANCE, "half a unit");
  });

  it("leaves an exponential with nothing in it as it is", () => {
    assert.equal(scaledExp(Number.NEGATIVE_INFINITY, SUBNORMAL_TARGET_SCALE), 0);
    assert.ok(Number.isNaN(scaledExp(Number.NaN, SUBNORMAL_TARGET_SCALE)));
    assert.equal(scaledExp(0, 0.5), 0.5);
  });
});

describe(`continuous inverses against closed forms (seed ${baseSeed}; rerun with INVERSE_SUBNORMAL_SEED=${baseSeed})`, () => {
  it("BETA.INV(p, 1, b) is −expm1(ln(1 − p) / b) for a subnormal b", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const b = subnormal(random);
      const p = Math.min(SMALLEST_NORMAL / 2, b * logUniform(random, 0.05, 3));
      closeTo(betaQuantile(p, 1, b), -Math.expm1(Math.log1p(-p) / b), RELATIVE_TOLERANCE, `seed ${baseSeed}: p ${p}, b ${b}`);
    });
  });

  it("GAMMA.INV(p, 2, 1) is √(2p) and CHISQ.INV.RT(q, 2) is −2 ln q", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const p = subnormal(random);
      closeTo(gammaQuantile(p, 2, 1), Math.sqrt(2 * p), RELATIVE_TOLERANCE, `seed ${baseSeed}: gamma at ${p}`);
      closeTo(chiSquareUpperQuantile(p, 2), -2 * Math.log(p), RELATIVE_TOLERANCE, `seed ${baseSeed}: chi-square at ${p}`);
    });
  });

  it("F.INV.RT(q, 2, 4) is 2/√q − 2", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const q = subnormal(random);
      closeTo(fUpperQuantile(q, 2, 4), 2 / Math.sqrt(q) - 2, RELATIVE_TOLERANCE, `seed ${baseSeed}: ${q}`);
    });
  });

  it("T.INV(p, 2) is −1/√(2p) and T.INV.2T(p, 2) is 1/√p", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const p = subnormal(random);
      closeTo(studentQuantile(p, 2), -1 / Math.sqrt(2 * p), RELATIVE_TOLERANCE, `seed ${baseSeed}: one tail at ${p}`);
      closeTo(studentTwoTailQuantile(p, 2), 1 / Math.sqrt(p), RELATIVE_TOLERANCE, `seed ${baseSeed}: two tails at ${p}`);
    });
  });

  it("T.INV.2T of the smallest normal p halves it at scale 1, as before", () => {
    // Its half is subnormal, but p is not: a scale taken from the half would move the answer by units in its last bit.
    const p = 2 ** -1022;
    assert.equal(studentTwoTailQuantile(p, 20), cappedStudentUpperQuantile(p / 2, 20));
  });
});

// A probability p in [½, 1) is a whole multiple of 2^−53, so P(S ≤ k) is an integer over 2^(53n), and a subnormal
// target an integer over 2^1074: both are compared exactly.
const PROBABILITY_BITS = 53n;
const SUBNORMAL_BITS = 1074n;
// The engine's tie tolerance (1e-12 of the target), rounded up to a power of 2 so the band is exact too.
const TIE_BAND_BITS = 39n;

interface Binomial {
  trials: number;
  p: number;
}

const choose = (n: number, k: number): bigint => Array.from({ length: k }, (_, i) => i).reduce((product, i) => (product * BigInt(n - i)) / BigInt(i + 1), 1n);

/** 2^(53n) · P(S ≤ k), exactly. */
function scaledCumulative({ trials, p }: Binomial, k: number): bigint {
  const success = BigInt(p * 2 ** Number(PROBABILITY_BITS));
  const failure = (1n << PROBABILITY_BITS) - success;
  return Array.from({ length: k + 1 }, (_, i) => i).reduce((sum, i) => sum + choose(trials, i) * success ** BigInt(i) * failure ** BigInt(trials - i), 0n);
}

/** Whether P(S ≤ k) ≥ fraction · units · 2^−1074, as integers. */
const reaches = (binomial: Binomial, k: number, units: bigint, [numerator, denominator]: [bigint, bigint]): boolean =>
  k >= 0 && (scaledCumulative(binomial, k) * denominator) << SUBNORMAL_BITS >= (units * numerator) << (PROBABILITY_BITS * BigInt(binomial.trials));

/** n and a p close to 1 whose chance of no successes, (1 − p)^n, lies deep among the subnormals. */
function nearlyCertain(random: Random): Binomial {
  const trials = 21 + Math.floor(random() * 40);
  const failure = 2 ** (-logUniform(random, 1030, 1074) / trials);
  return { trials, p: 1 - failure };
}

/** A target one unit either side of the exact P(S ≤ k), for a k whose cumulative is subnormal. */
function targetBeside(binomial: Binomial, random: Random): bigint {
  const subnormalCounts = Array.from({ length: binomial.trials }, (_, k) => k).filter((k) => !reaches(binomial, k, 1n << 52n, [1n, 1n]));
  const k = subnormalCounts[Math.floor(random() * subnormalCounts.length)] ?? 0;
  const below = (scaledCumulative(binomial, k) << SUBNORMAL_BITS) >> (PROBABILITY_BITS * BigInt(binomial.trials));
  return below === 0n || random() < 0.5 ? below + 1n : below;
}

describe(`BINOM.INV against the exact cumulative (seed ${baseSeed}; rerun with INVERSE_SUBNORMAL_SEED=${baseSeed})`, () => {
  it("answers a count whose cumulative reaches the target and whose predecessor's does not", () => {
    const band: [bigint, bigint] = [(1n << TIE_BAND_BITS) - 1n, 1n << TIE_BAND_BITS];
    forTrials(baseSeed, TRIALS, (random) => {
      const binomial = nearlyCertain(random);
      const units = targetBeside(binomial, random);
      const answer = binomialQuantile(binomial.trials, binomial.p, Number(units) * Number.MIN_VALUE);
      const label = `seed ${baseSeed}: n ${binomial.trials}, p ${binomial.p}, ${units} units: ${answer}`;
      assert.ok(reaches(binomial, answer, units, band), `${label} falls short`);
      assert.ok(!reaches(binomial, answer - 1, units, [1n, 1n]), `${label} is past the smallest`);
    });
  });
});

describe("the callers of a two-sided t at the smallest alpha", () => {
  // With 2 degrees of freedom P(|T| > t) = 1 − t / √(2 + t²), so the quantile is 1/√p to well past a double's precision.
  const DF = 2;
  const reach = 1 / Math.sqrt(Number.MIN_VALUE);

  it("OLS.PREDICT's interval", () => {
    const model = predictionModel({ ys: [2, 5, 4, 9], columns: [[1, 3, 4, 6]], byRows: false }, true);
    assert.equal(model.df, DF);
    const [mean, meanSe, low, high] = predictionRow(model, [3], Number.MIN_VALUE).map(Number);
    closeTo(high - mean, reach * meanSe, RELATIVE_TOLERANCE, "upper reach");
    closeTo(mean - low, reach * meanSe, RELATIVE_TOLERANCE, "lower reach");
  });

  it("QUANTREG.PREDICT's interval", () => {
    const fit = {
      q: 0.5,
      coefficients: [0, 1],
      covariance: [
        [4, 0],
        [0, 1],
      ],
      residuals: [1, -1, 1, -1],
      bandwidth: 1,
      sparsity: 1,
      pseudoRSquared: 0,
    };
    const [mean, error, low, high] = quantilePredictionRow(fit, [0], Number.MIN_VALUE).map(Number);
    assert.deepEqual([mean, error], [0, 2]);
    closeTo(high, 2 * reach, RELATIVE_TOLERANCE, "upper reach");
    closeTo(low, -2 * reach, RELATIVE_TOLERANCE, "lower reach");
  });

  it("DUNNETT's critical value for one comparison", () => {
    closeTo(dunnettCritical(Number.MIN_VALUE, loadingsOf(5, [5]), DF, "two-sided"), reach, RELATIVE_TOLERANCE, "one comparison");
  });

  it("POWER.TTEST answers #NUM! at a subnormal tail level, its power 1 − CDF being unable to resolve it", () => {
    ["=POWER.TTEST(1,2,5E-324)", "=POWER.TTEST(10,2,5E-324)", "=POWER.TTEST(0,3,5E-324)", "=POWER.TTEST(1,2,1E-310)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });
});

describe("POWER.TTEST's critical value, kept as it was", () => {
  it("keeps the bracket's cap, past which its power 1 − CDF cancels", () => {
    // ν = 0.5 puts the root past the cap: the cap's tail misses alpha and the power is #NUM!, as before.
    [
      "=POWER.TTEST(0,1.25,6E-155)",
      "=POWER.TTEST(1,1.25,6E-155)",
      '=POWER.TTEST(0,1.25,3E-155,,1,"larger")',
      '=POWER.TTEST(0,1.25,3E-155,,1,"smaller")',
    ].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
  });

  // The lowest alpha whose exact tail is normal: half of it two-sided. A formula cannot reach the predecessor, which its
  // subtraction rounds back up, so the design is given directly.
  const LOWEST_LEVELS: [TestDesign["alternative"], number][] = [
    ["two-sided", 2 * SMALLEST_NORMAL],
    ["larger", SMALLEST_NORMAL],
    ["smaller", SMALLEST_NORMAL],
  ];
  LOWEST_LEVELS.forEach(([alternative, lowest]) => {
    it(`answers #NUM! just below the lowest ${alternative} level, and as before at it`, () => {
      const design = (alpha: number): TestDesign => ({ alpha, ratio: 1, alternative });
      const below = design(lowest - Number.MIN_VALUE);
      assert.ok(Number.isNaN(tTestPower(1, 2, below)), "power");
      assert.equal(solvePower({ effect: 1, nobs: null, power: 0.8 }, below, tTestPower), NUM_ERROR, "nobs");
      assert.equal(solvePower({ effect: null, nobs: 2, power: 0.8 }, below, tTestPower), NUM_ERROR, "effect");
      assert.equal(tTestPower(1, 2, design(lowest)), alternative === "smaller" ? 0 : Number.EPSILON, "power at the level");
    });
  });
});

describe("a t critical value past the largest double, times a scale", () => {
  // References from the generator's reach cases; df = 1 at alpha 2E-309 puts the critical value past the largest double.
  const ALPHA = 2e-309;
  const ols = (ys: number[]): number[] => predictionRow(predictionModel({ ys, columns: [[1, 2, 3]], byRows: false }, true), [2], ALPHA).map(Number);
  const quantile = (variance: number): number[] =>
    quantilePredictionRow(
      {
        q: 0.5,
        coefficients: [0, 1],
        covariance: [
          [variance, 0],
          [0, 1],
        ],
        residuals: [1, -1, 1],
        bandwidth: 1,
        sparsity: 1,
        pseudoRSquared: 0,
      },
      [0],
      ALPHA,
    ).map(Number);

  it("is 0 for a zero scale", () => {
    assert.deepEqual(ols([1, 2, 3]), [2, 0, 2, 2, 2, 2]);
    assert.deepEqual(quantile(0), [0, 0, 0, 0]);
  });

  it("OLS.PREDICT's intervals", () => {
    const [mean, , low, high, observedLow, observedHigh] = ols([0, 0.1, 0]);
    [high - mean, mean - low].forEach((reach) => closeTo(reach, 1.5005271935951779e307, RELATIVE_TOLERANCE, "mean"));
    [observedHigh - mean, mean - observedLow].forEach((reach) => closeTo(reach, 3.0010543871903557e307, RELATIVE_TOLERANCE, "observation"));
  });

  it("QUANTREG.PREDICT's interval", () => {
    const [, , low, high] = quantile(0.01);
    closeTo(high, 3.1830988618379085e307, RELATIVE_TOLERANCE, "upper");
    closeTo(low, -3.1830988618379085e307, RELATIVE_TOLERANCE, "lower");
  });

  it("CONFIDENCE.T", () => {
    assertClose(formulaValue("=CONFIDENCE.T(2E-309,0.5,2)"), 1.1253953951963832e308, "Cauchy margin");
  });

  it("at degrees of freedom far below 1, from logs that hold no difference of large logs", () => {
    // ln t divides by ν = 7E-17, which magnifies any rounding in the log of the tail's constant.
    closeTo(studentReach(twoTailCritical(1 - 2 ** -44, 7e-17), 1e-100), 1.9491696907377223e244, RELATIVE_TOLERANCE, "reach");
  });

  it("is 0 for a zero scale even where the critical value's log overflows", () => {
    assert.equal(studentReach(twoTailCritical(0.05, 1e-310), 0), 0);
  });

  it("CONFIDENCE.T multiplies before it divides where the product is finite", () => {
    // sd · critical is a few smallest doubles, which halve to two of them; sd / √4 first is half of one, which rounds to 0.
    assert.equal(formulaValue("=CONFIDENCE.T(0.05,5E-324,4)"), 2 * Number.MIN_VALUE);
  });
});

describe("a scaled tail whose numerator alone is past the largest double", () => {
  it("is the tail times the scale, not the scale", () => {
    closeTo(binomialCdf(0, 1e308, 1e-307, SUBNORMAL_TARGET_SCALE) / SUBNORMAL_TARGET_SCALE, 4.539992976248489e-5, RELATIVE_TOLERANCE, "P(X ≤ 0)");
  });
});

describe("answers as before at a normal target", () => {
  it("T.INV near the median at large degrees of freedom", () => {
    assert.equal(studentQuantile(0.499999999999991, 1e8), -2.2541623096195386e-14);
  });

  it("CONFIDENCE.T at an alpha near 1", () => {
    assert.equal(formulaValue("=CONFIDENCE.T(0.999999999999982,1,100000001)"), 2.254162298348727e-18);
  });

  it("BAYES.NORMAL's interval at fractional degrees of freedom, its t quantile capped below the largest double", () => {
    // Its far-tail accuracy is not this change's: the cap is kept, so the interval answers as before.
    assert.equal(formulaValue('=INDEX(BAYES.NORMAL({"x"},0,1,0.002,2E-103,0.95),1,6)'), 8.988465674311571e257);
  });

  it("BAYES.NORMAL's interval, whose degrees of freedom 2α overflow", () => {
    // An engine snapshot: the t search stops a few units short of the normal quantile at the upper tail 0.45 it is
    // given, mpmath's 0.12566134685507402.
    assert.equal(formulaValue('=INDEX(BAYES.NORMAL({"x"},0,1,1E308,1E308,0.1),1,6)'), 0.1256613468550739);
  });
});

describe("a half-width past the largest double", () => {
  // The half-width itself must be a double: past it each end is #NUM!, even where a center would bring one back.
  it("is #NUM! for DIST's t ppf though loc would bring it back", () => {
    assert.equal(formulaValue('=DIST("t",1.5E-309,{1,1E308,1},"ppf")'), "#NUM!");
  });

  it("is #NUM! at both ends of a coefficient table's interval", () => {
    assert.deepEqual(inference(1e308, 1.6e-124, 0.003).slice(2), [NUM_ERROR, NUM_ERROR]);
    assert.deepEqual(testedRow("x", 1e308, 1.6e-124, { df: 0.003 }).slice(5), [NUM_ERROR, NUM_ERROR]);
  });

  it("is #NUM! at both ends where the critical value is a double and only its product overflows", () => {
    // t = 1 and its p are kept: only the ends need the half-width.
    assert.deepEqual(inference(1e308, 1e308, 3), [1, 0.3910022189557706, NUM_ERROR, NUM_ERROR]);
    assert.deepEqual(testedRow("x", 1e308, 1e308, { df: 3 }), ["x", 1e308, 1e308, 1, 0.3910022189557706, NUM_ERROR, NUM_ERROR]);
    const fit = {
      q: 0.5,
      coefficients: [0, 1],
      covariance: [
        [1e308, 0],
        [0, 1],
      ],
      residuals: [1, -1, 1],
      bandwidth: 1,
      sparsity: 1,
      pseudoRSquared: 0,
    };
    assert.deepEqual(quantilePredictionRow(fit, [0], 1e-160), [0, 1e154, NUM_ERROR, NUM_ERROR]);
  });

  it("is #NUM! at both ends of a quantile-regression prediction's interval", () => {
    const fit = {
      q: 0.5,
      coefficients: [0, 1],
      covariance: [
        [1e300, 0],
        [0, 1],
      ],
      residuals: [1, -1, 1],
      bandwidth: 1,
      sparsity: 1,
      pseudoRSquared: 0,
    };
    assert.deepEqual(quantilePredictionRow(fit, [0], 2e-309).slice(2), [NUM_ERROR, NUM_ERROR]);
  });
});

describe("a one-sided t quantile past the largest double, times a scale", () => {
  it("DIST's t ppf, loc + scale · quantile", () => {
    closeTo(Number(formulaValue('=DIST("t",5E-324,{1,0,5E-324},"ppf")')), -0.3183098861837907, RELATIVE_TOLERANCE, "subnormal q, Cauchy");
    closeTo(Number(formulaValue('=DIST("t",1E-160,{0.5,0,1E-20},"ppf")')), -1.02849115631634e299, RELATIVE_TOLERANCE, "normal q, half a degree of freedom");
    closeTo(Number(formulaValue('=DIST("t",0.975,{0.003,1E132,1E-300},"ppf")')), 2.3023582651105557e132, RELATIVE_TOLERANCE, "above ½, with a loc");
  });

  it("one-sided, its two-sided tail taken as 2q", () => {
    closeTo(studentReach(upperCritical(0.025, 0.003), 1e-300), 1.3023582651109173e132, RELATIVE_TOLERANCE, "reach");
  });

  it("a coefficient table's interval", () => {
    const reach = 1.3023582651109173e132;
    const [, , low, high] = inference(0, 1e-300, 0.003).map(Number);
    closeTo(high, reach, RELATIVE_TOLERANCE, "OLS upper");
    closeTo(low, -reach, RELATIVE_TOLERANCE, "OLS lower");
    const row = testedRow("x", 0, 1e-300, { df: 0.003 }).map(Number);
    closeTo(row[6], reach, RELATIVE_TOLERANCE, "tested upper");
    closeTo(row[5], -reach, RELATIVE_TOLERANCE, "tested lower");
  });
});
