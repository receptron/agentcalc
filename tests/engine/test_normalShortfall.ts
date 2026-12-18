// VAR.PARAM and CVAR's parametric method where the spread times the normal factor overflows (#315), the rule #310 fixed
// for NORM.INV. mpmath references come from RISK_PARAMETRIC_CASES in
// tests/tools/generate_inverse_subnormal_target_reference.py; the assertion labelled an engine snapshot pins what the
// engine gives where it differs from its reference.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { normalDensity, normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { locationPlusScaled } from "../../src/engine/functions/location-scale-math.ts";
import { normalShortfall } from "../../src/engine/functions/normal-shortfall-math.ts";
import { conditionalVar, parametricVar } from "../../src/engine/functions/risk-metrics-math.ts";
import { sampleMean } from "../../src/engine/functions/sampleMean.ts";
import { sampleStdev } from "../../src/engine/functions/statistical-math.ts";

const LARGEST = Number.MAX_VALUE;
// normalQuantile's own error (#311), carried through the fit to the answer.
const Z_TOLERANCE = 1e-14;
const RETURNS = [0.01, -0.02, 0.015, -0.005, 0.03, -0.01];

const REFERENCES: readonly (readonly [string, number])[] = [
  ["=VAR.PARAM({0,1.5E308},0.975)", -1.3288557365245166e308],
  ['=CVAR({0,1.5E308},0.975,"parametric")', -1.7296143111636977e308],
  ["=VAR.PARAM({0,8E307},0.9999)", -1.7037934209682341e308],
  ["=VAR.PARAM({1.5E308,-1E307},0.95)", -1.160939445882678e308],
  ['=CVAR({1.5E308,-1E307},0.9,"parametric")', -1.2855369695422247e308],
];

const fitOf = (returns: readonly number[], confidence: number): { mean: number; spread: number; tail: number } => ({
  mean: sampleMean(returns),
  spread: Number(sampleStdev([...returns])),
  tail: 1 - confidence,
});

describe("VAR.PARAM and CVAR where the spread times the normal factor overflows", () => {
  it("answer the finite value the mean brings back, against mpmath", () => {
    REFERENCES.forEach(([formula, expected]) => assertRelativelyClose(formulaValue(formula), expected, formula, Z_TOLERANCE));
  });

  it("stay #NUM! where the answer is past the largest double", () => {
    ["=VAR.PARAM({-1E308,1E308},0.975)", '=CVAR({-1E308,1E308},0.975,"parametric")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("engine snapshot, not a reference: within z's error of the largest double the answer may be finite", () => {
    assert.equal(formulaValue('=CVAR({0,1.55904104452005E308},0.975,"parametric")'), -1.7976931348623131e308);
  });

  it("keep every answer whose scaled term is finite as written, rounded twice", () => {
    const fit = fitOf(RETURNS, 0.975);
    assert.equal(parametricVar(RETURNS, 0.975), fit.mean + fit.spread * normalQuantile(fit.tail));
    [0.9, 0.95].forEach((confidence) => {
      const { mean, spread, tail } = fitOf(RETURNS, confidence);
      const expected = mean - (spread * normalDensity(normalQuantile(tail))) / tail;
      assert.equal(conditionalVar(RETURNS, confidence, "parametric"), expected, `CVAR at ${confidence}`);
    });
  });
});

describe("normalShortfall", () => {
  it("is mean − (spread · φ(z)) / tail as written where that term is finite", () => {
    [0.1, 0.05, 0.025].forEach((tail) => {
      const density = normalDensity(normalQuantile(tail));
      assert.equal(normalShortfall(0.003, 0.02, tail), 0.003 - (0.02 * density) / tail, `tail ${tail}`);
    });
    assert.equal(normalShortfall(0, LARGEST / 4, 0.5), -(LARGEST / 4) * normalDensity(0) * 2);
  });

  it("rounds the factor φ(z) / tail once and the sum once where the term overflows", () => {
    const tail = 0.025;
    const factor = normalDensity(normalQuantile(tail)) / tail;
    assert.equal(((LARGEST / 2) * normalDensity(normalQuantile(tail))) / tail, Number.POSITIVE_INFINITY);
    const answer = normalShortfall(LARGEST, LARGEST / 2, tail);
    assert.ok(Number.isFinite(answer), String(answer));
    assert.equal(answer, locationPlusScaled(LARGEST, LARGEST / 2, -factor));
  });

  it("is −Infinity where the answer is past the largest double, and passes NaN through", () => {
    assert.equal(normalShortfall(0, LARGEST, 0.025), Number.NEGATIVE_INFINITY);
    assert.equal(normalShortfall(-LARGEST, LARGEST / 2, 0.01), Number.NEGATIVE_INFINITY);
    assert.ok(Number.isNaN(normalShortfall(Number.NaN, LARGEST, 0.025)));
    assert.ok(Number.isNaN(normalShortfall(0, 1, Number.NaN)));
  });
});
