// VAR.PARAM and CVAR's parametric method where the spread times the normal factor overflows (#315), the rule #310 fixed
// for NORM.INV, and where the fit itself overflows (#319). mpmath references come from RISK_PARAMETRIC_CASES and
// RISK_FIT_OVERFLOW_CASES in
// tests/tools/generate_inverse_subnormal_target_reference.py; the assertion labelled an engine snapshot pins what the
// engine gives where it differs from its reference. The rounding itself is held to exactDyadic.ts's oracle over the
// engine's own fitted doubles, which shares no code with the engine.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose, closeTo } from "./closeness.ts";
import { dyadicOf, exactMean, exactProduct, exactSum, exactSumOfProducts, roundedToDouble } from "./exactDyadic.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { normalDensity, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { lossTail, type LossTail } from "../../src/engine/functions/loss-tail-math.ts";
import { normalShortfall, shortfallFactor } from "../../src/engine/functions/normal-shortfall-math.ts";
import { overflowFreeMean } from "../../src/engine/functions/overflow-free-mean-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { conditionalVar, parametricVar } from "../../src/engine/functions/risk-metrics-math.ts";
import { sampleMean } from "../../src/engine/functions/sampleMean.ts";
import { scaledSampleStdev } from "../../src/engine/functions/scaled-spread-math.ts";
import { sampleStdev } from "../../src/engine/functions/statistical-math.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const LARGEST = Number.MAX_VALUE;
// normalQuantile's own error (#311), carried through the fit to the answer.
const Z_TOLERANCE = 1e-14;
const RETURNS = [0.01, -0.02, 0.015, -0.005, 0.03, -0.01];

const REFERENCES: readonly (readonly [string, number])[] = [
  ["=VAR.PARAM({0,1.5E308},0.975)", -1.3288557365245166e308],
  ['=CVAR({0,1.5E308},0.975,"parametric")', -1.7296143111636977e308],
  ["=VAR.PARAM({0,8E307},0.9999)", -1.7037934209682341e308],
  ["=VAR.PARAM({0,-1.5E308},0.025)", 1.328855736524517e308],
  ["=VAR.PARAM({1.5E308,-1E307},0.95)", -1.160939445882678e308],
  ['=CVAR({1.5E308,-1E307},0.9,"parametric")', -1.2855369695422247e308],
];

const fitOf = (returns: readonly number[], confidence: number): { mean: number; spread: number; loss: LossTail } => ({
  mean: sampleMean(returns),
  spread: Number(sampleStdev([...returns])),
  loss: lossTail(confidence),
});

type Fit = ReturnType<typeof fitOf>;
const zOf = ({ loss }: Fit): number => loss.z;
const shortfallFactorOf = ({ loss }: Fit): number => -(normalDensity(loss.z) / loss.tail);
const atTail = (tail: number): LossTail => ({ z: normalQuantile(tail), tail });

/** The exact mean + spread · factor of the engine's fitted doubles, rounded once; past the largest double #NUM!. */
function roundedOnce(returns: readonly number[], confidence: number, factorOf: (fit: Fit) => number): number | string {
  const fit = fitOf(returns, confidence);
  const answer = roundedToDouble(exactSumOfProducts(fit.mean, [fit.spread], [factorOf(fit)]));
  return Number.isFinite(answer) ? answer : "#NUM!";
}

// (formula, its returns, confidence, the normal factor of its fit).
const ROUNDED_ONCE: readonly (readonly [string, readonly number[], number, (fit: Fit) => number])[] = [
  ["=VAR.PARAM({0,1.5E308},0.975)", [0, 1.5e308], 0.975, zOf],
  ["=VAR.PARAM({0,1.3E308},0.975)", [0, 1.3e308], 0.975, zOf],
  ["=VAR.PARAM({0,8E307},0.9999)", [0, 8e307], 0.9999, zOf],
  ["=VAR.PARAM({0,-1.5E308},0.025)", [0, -1.5e308], 0.025, zOf],
  ["=VAR.PARAM({1.5E308,-1E307},0.95)", [1.5e308, -1e307], 0.95, zOf],
  ['=CVAR({0,1.5E308},0.975,"parametric")', [0, 1.5e308], 0.975, shortfallFactorOf],
  ['=CVAR({1.5E308,-1E307},0.9,"parametric")', [1.5e308, -1e307], 0.9, shortfallFactorOf],
  // Both regrouped products round to −MAX; adding the mean then disagrees with the once-rounded sum, in opposite ways.
  [
    '=CVAR({1.48520315499327E308,-1.48520315499327E308,-4E292},0.72368,"parametric")',
    [1.48520315499327e308, -1.48520315499327e308, -4e292],
    0.72368,
    shortfallFactorOf,
  ],
  [
    '=CVAR({1.48167400622845E308,-1.48167400622845E308,-2.4E292},0.72497,"parametric")',
    [1.48167400622845e308, -1.48167400622845e308, -2.4e292],
    0.72497,
    shortfallFactorOf,
  ],
];

describe("VAR.PARAM and CVAR where the spread times the normal factor overflows", () => {
  it("answer the finite value the mean brings back, against mpmath", () => {
    REFERENCES.forEach(([formula, expected]) => assertRelativelyClose(formulaValue(formula), expected, formula, Z_TOLERANCE));
  });

  it("round the exact sum of the fitted mean and spread times the normal factor once", () => {
    ROUNDED_ONCE.forEach(([formula, returns, confidence, factorOf]) =>
      assert.equal(formulaValue(formula), roundedOnce(returns, confidence, factorOf), formula),
    );
    assert.equal(formulaValue("=VAR.PARAM({0,1.3E308},0.975)"), -1.1516749716545813e308);
    assert.equal(formulaValue('=CVAR({1.48520315499327E308,-1.48520315499327E308,-4E292},0.72368,"parametric")'), -LARGEST);
    assert.equal(formulaValue('=CVAR({1.48167400622845E308,-1.48167400622845E308,-2.4E292},0.72497,"parametric")'), "#NUM!");
  });

  it("stay #NUM! where the answer is past the largest double", () => {
    ["=VAR.PARAM({-1E308,1E308},0.975)", '=CVAR({-1E308,1E308},0.975,"parametric")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("engine snapshot, not a reference: within the fit's error of the largest double the answer may be finite", () => {
    assert.equal(formulaValue('=CVAR({0,1.56307778867433E308},0.97472,"parametric")'), -LARGEST);
  });

  it("keep every answer whose scaled term is finite as written, rounded twice, where φ(z) is a normal double", () => {
    const fit = fitOf(RETURNS, 0.95);
    assert.equal(parametricVar(RETURNS, 0.95), fit.mean + fit.spread * fit.loss.z);
    [0.9, 0.95].forEach((confidence) => {
      const { mean, spread, loss } = fitOf(RETURNS, confidence);
      const expected = mean - (spread * normalDensity(loss.z)) / loss.tail;
      assert.equal(conditionalVar(RETURNS, confidence, "parametric"), expected, `CVAR at ${confidence}`);
    });
  });
});

describe("normalShortfall", () => {
  it("is mean − (spread · φ(z)) / tail as written where that term is finite and φ(z) a normal double", () => {
    [0.1, 0.05, 0.025].forEach((tail) => {
      const density = normalDensity(normalQuantile(tail));
      assert.equal(normalShortfall(0.003, 0.02, atTail(tail)), 0.003 - (0.02 * density) / tail, `tail ${tail}`);
    });
    assert.equal(normalShortfall(0, LARGEST / 4, atTail(0.5)), -(LARGEST / 4) * normalDensity(0) * 2);
  });

  it("rounds the factor φ(z) / tail once and the sum once where the term overflows", () => {
    const tail = 0.025;
    const factor = -(normalDensity(normalQuantile(tail)) / tail);
    assert.equal(((LARGEST / 2) * normalDensity(normalQuantile(tail))) / tail, Number.POSITIVE_INFINITY);
    const answer = normalShortfall(LARGEST, LARGEST / 2, atTail(tail));
    assert.ok(Number.isFinite(answer), String(answer));
    assert.equal(answer, roundedToDouble(exactSumOfProducts(LARGEST, [LARGEST / 2], [factor])));
  });

  it("is −Infinity where the answer is past the largest double, and passes NaN through", () => {
    assert.equal(normalShortfall(0, LARGEST, atTail(0.025)), Number.NEGATIVE_INFINITY);
    assert.equal(normalShortfall(-LARGEST, LARGEST / 2, atTail(0.01)), Number.NEGATIVE_INFINITY);
    assert.ok(Number.isNaN(normalShortfall(Number.NaN, LARGEST, atTail(0.025))));
    assert.ok(Number.isNaN(normalShortfall(0, 1, atTail(Number.NaN))));
    // Spread times the rounded factor is finite here though the written term overflows.
    assert.ok(Number.isNaN(normalShortfall(Number.POSITIVE_INFINITY, 1.1796691751436367e308, atTail(1 - 0.84097))));
  });

  it("rounds the mean plus the spread times a subnormal φ(z)'s lifted factor once, at a plain and a shifted spread", () => {
    const factor = shortfallFactor(lossTail(Number.MIN_VALUE));
    assert.ok(factor.exponent < 0, JSON.stringify(factor));
    [
      [-1e308, 1e308, 5.67e-14],
      [-1.5e308, 1.5e308],
      [1.7e308, 1.7e308, -1.7e308],
    ].forEach((returns) => {
      const spread = scaledSampleStdev(returns);
      assert.ok(typeof spread === "object" && "mantissa" in spread, JSON.stringify(spread));
      const product = exactProduct(spread.mantissa, factor.mantissa);
      const term = { integer: product.integer, power: product.power + spread.exponent + factor.exponent };
      const expected = roundedToDouble(exactSum(dyadicOf(overflowFreeMean(returns)), term));
      assert.equal(conditionalVar(returns, Number.MIN_VALUE, "parametric"), expected, returns.join(","));
    });
    assert.equal(
      normalShortfall(1e-300, 1, lossTail(Number.MIN_VALUE)),
      roundedToDouble(exactSumOfProducts(1e-300, [timesPowerOfTwo(1, factor.exponent)], [factor.mantissa])),
    );
  });
});

// (formula, its mpmath answer, tolerance): the mean cancels most of the scaled term in the CVAR row, which multiplies z's
// error by their ratio, as in its unscaled twin {1E307,1.7E307}.
const CANCELLING_TOLERANCE = 1e-13;
const FIT_OVERFLOW_REFERENCES: readonly (readonly [string, number, number])[] = [
  ["=VAR.PARAM({1E308,1.7E308},0.99)", 1.9851655000676932e307, Z_TOLERANCE],
  ['=CVAR({1E308,1.7E308},0.99,"parametric")', 3.0786266035065156e306, CANCELLING_TOLERANCE],
  ["=VAR.PARAM({-1.5E308,1.5E308},0.6)", -5.374303638638749e307, Z_TOLERANCE],
  ['=CVAR({-1.5E308,1.5E308},0.5,"parametric")', -1.6925687506432688e308, Z_TOLERANCE],
  ["=VAR.PARAM({-1.4E308,1.5E308},0.5)", 4.999999999999998e306, Z_TOLERANCE],
  ['=CVAR({-1.4E308,1.5E308},0.5,"parametric")', -1.5861497922884933e308, Z_TOLERANCE],
  ["=VAR.PARAM({1.5E308,-1.5E308},0.4)", 5.374303638638749e307, Z_TOLERANCE],
  ["=VAR.PARAM({1.5E308,1.7E308,-1.6E308},0.7)", -4.3692571621155364e307, Z_TOLERANCE],
  ['=CVAR({1.5E308,1.7E308,-1.6E308},0.7,"parametric")', -1.6110321355041648e308, Z_TOLERANCE],
];

// (formula, its mpmath mean, relative tolerance). At 0.5, z is 0 and VAR is the mean. The engine rounds the exact sum, then
// the quotient: the integer rows are exact; the decimal rows round their sum first, so they get two units, relative.
const MEAN_TOLERANCE = 2 * Number.EPSILON;
const MEAN_REFERENCES: readonly (readonly [string, number, number])[] = [
  ["=VAR.PARAM({1E308,1E308,5,-1E308,-1E308},0.5)", 1.0, 0],
  ["=VAR.PARAM({5,1E308,1E308,-1E308,-1E308},0.5)", 1.0, 0],
  ["=VAR.PARAM({1E308,1E308,-1E308,-1E308,5},0.5)", 1.0, 0],
  ["=VAR.PARAM({1.7E308,1.7E308,0.1,-1.7E308,-1.7E308,0.2},0.5)", 0.05, MEAN_TOLERANCE],
  ["=VAR.PARAM({0.2,1.7E308,1.7E308,-1.7E308,0.1,-1.7E308},0.5)", 0.05, MEAN_TOLERANCE],
  ["=VAR.PARAM({-1.7E308,-1.7E308,-0.3,1.7E308,1.7E308},0.5)", -0.06, MEAN_TOLERANCE],
];

/** The exact mean, rounded once, + the engine's shifted spread · 2^exponent · factor, rounded once. */
function shiftedRoundedOnce(returns: readonly number[], confidence: number, factorOf: (fit: Fit) => number): number {
  const spread = scaledSampleStdev(returns);
  assert.ok(typeof spread === "object" && "mantissa" in spread && spread.exponent > 0, JSON.stringify(spread));
  const factor = factorOf({ mean: 0, spread: 0, loss: lossTail(confidence) });
  const product = exactProduct(spread.mantissa, factor);
  const mean = exactMean(returns);
  return roundedToDouble(exactSum(dyadicOf(mean), { integer: product.integer, power: product.power + spread.exponent }));
}

describe("VAR.PARAM and CVAR where the fit itself overflows (#319)", () => {
  it("answer the finite value of a mean or spread past the largest double, against mpmath", () => {
    FIT_OVERFLOW_REFERENCES.forEach(([formula, expected, tolerance]) => assertRelativelyClose(formulaValue(formula), expected, formula, tolerance));
  });

  it("round the exact sum of the mean and the shifted spread times the normal factor once", () => {
    const rows: readonly (readonly [readonly number[], number, (fit: Fit) => number])[] = [
      [[-1.5e308, 1.5e308], 0.6, zOf],
      [[-1.4e308, 1.5e308], 0.5000000000000001, zOf],
      [[1.5e308, 1.7e308, -1.6e308], 0.7, zOf],
      [[-1.5e308, 1.5e308], 0.5, shortfallFactorOf],
      [[1.5e308, 1.7e308, -1.6e308], 0.7, shortfallFactorOf],
      // Below ½ the complement 1 − 1E-20 rounds to 1, where Φ⁻¹ of it is not finite.
      [[-1.5e308, 1.5e308], 1e-20, zOf],
      [[-1.5e308, 1.5e308], 1e-20, shortfallFactorOf],
    ];
    rows.forEach(([returns, confidence, factorOf]) => {
      const answer = factorOf === zOf ? parametricVar(returns, confidence) : conditionalVar(returns, confidence, "parametric");
      assert.equal(answer, shiftedRoundedOnce(returns, confidence, factorOf), `${returns.join(",")} at ${confidence}`);
    });
  });

  it("answer the mean exactly at z of 0", () => {
    assert.equal(formulaValue("=VAR.PARAM({-1.5E308,1.5E308},0.5)"), 0);
    assert.equal(parametricVar([-1.4e308, 1.5e308], 0.5), exactMean([-1.4e308, 1.5e308]));
  });

  it("keep the mean of returns whose plain sum overflows though they cancel, in several orders, against mpmath", () => {
    MEAN_REFERENCES.forEach(([formula, expected, tolerance]) => {
      const value = formulaValue(formula);
      assert.ok(typeof value === "number", formula);
      closeTo(value, expected, tolerance, formula);
    });
  });

  it("stay #NUM! where the answer is past the largest double", () => {
    ["=VAR.PARAM({-1.5E308,1.5E308},0.975)", "=VAR.PARAM({1.7E308,1.7E308,1.6E308},0.01)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("keep the errors of a confidence at its bounds, too few returns, no spread and a non-finite return", () => {
    ["=VAR.PARAM({-1.5E308,1.5E308},0)", "=VAR.PARAM({-1.5E308,1.5E308},1)", '=CVAR({1E308,1.7E308},1,"parametric")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue("=VAR.PARAM({1.5E308},0.6)"), "#DIV/0!");
    assert.equal(formulaValue("=VAR.PARAM({1.7E308,1.7E308},0.6)"), "#DIV/0!");
    assert.equal(parametricVar([], 0.6), DIV_ZERO_ERROR);
    assert.equal(conditionalVar([], 0.6, "parametric"), DIV_ZERO_ERROR);
    [Number.NaN, Number.POSITIVE_INFINITY].forEach((bad) => {
      assert.ok(Number.isNaN(parametricVar([bad, -1.5e308, 1.5e308], 0.6)), String(bad));
      assert.ok(!Number.isFinite(Number(conditionalVar([bad, 1e308, 1.7e308], 0.5, "parametric"))), String(bad));
    });
  });
});
