// VAR.PARAM and CVAR's parametric method at a confidence whose double complement 1 − confidence rounds (#325). mpmath
// references come from RISK_SMALL_CONFIDENCE_CASES in tests/tools/generate_inverse_subnormal_target_reference.py,
// which takes the exact tail 1 − confidence of the confidence's double.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeTo } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { normalQuantile } from "../../src/engine/functions/distribution-math.ts";
import { lossTail } from "../../src/engine/functions/loss-tail-math.ts";

// normalQuantile's own error (#311), carried through the fit to the answer.
const Z_TOLERANCE = 1e-14;
const SEED = 325;
const TRIALS = 20000;
const HALF = 0.5;
const SMALLEST_EXPONENT = -320;

// Relative, as several answers are far below 1. φ(z)'s relative error is z² times z's, and a double z near 38 carries half a unit: the subnormal-φ rows get this much.
const SUBNORMAL_DENSITY_TOLERANCE = 2e-13;
// The mean cancels most of that term, which multiplies its error by their ratio.
const CANCELLING_TOLERANCE = 5e-11;

const REFERENCES: readonly (readonly [string, number, number])[] = [
  ["=VAR.PARAM({1,1.01},1E-20)", 1.0704946348715247, Z_TOLERANCE],
  ['=CVAR({1,1.01},1E-20,"parametric")', 1.005, Z_TOLERANCE],
  ["=VAR.PARAM({1.04,1.16},6E-17)", 1.8028451466779816, Z_TOLERANCE],
  ["=VAR.PARAM({1.04,1.16},1.6E-16)", 1.7928690600564525, Z_TOLERANCE],
  ['=CVAR({-1,1},6E-17,"parametric")', -7.128103010487687e-16, Z_TOLERANCE],
  ['=CVAR({-1,1},1.6E-16,"parametric")', -1.8745867420854403e-15, Z_TOLERANCE],
  ["=VAR.PARAM({0.01,-0.02},1E-100)", 0.4462780981664706, Z_TOLERANCE],
  ['=CVAR({0.01,-0.02},1E-100,"parametric")', -0.005, Z_TOLERANCE],
  ["=VAR.PARAM({-1,1},5E-324)", 54.401126733072516, Z_TOLERANCE],
  ['=CVAR({-1E308,1E308},5E-324,"parametric")', -2.6895867148385885e-14, SUBNORMAL_DENSITY_TOLERANCE],
  ['=CVAR({-1E308,1E308,5.67E-14},5E-324,"parametric")', -1.1825004651615047e-16, CANCELLING_TOLERANCE],
  ['=CVAR({-1.5E308,1.5E308},5E-324,"parametric")', -4.034380072257883e-14, SUBNORMAL_DENSITY_TOLERANCE],
  ['=CVAR({-1,1},1E-310,"parametric")', -5.330110705371083e-309, SUBNORMAL_DENSITY_TOLERANCE],
  ["=VAR.PARAM({0.01,-0.02,0.015},0.3)", 0.011593408160532118, Z_TOLERANCE],
  ['=CVAR({0.01,-0.02,0.015},0.3,"parametric")', -0.00773578327882816, Z_TOLERANCE],
];

/** A double `steps` units of the last place away from `x`, within one binade. */
function unitsFrom(x: number, steps: number): number {
  const bits = new BigInt64Array(new Float64Array([x]).buffer);
  bits[0] = (bits[0] ?? 0n) + BigInt(steps);
  return new Float64Array(bits.buffer)[0] ?? Number.NaN;
}

// A confidence anywhere in (0, 1): uniform, log-uniform down to subnormal, units around ½, near 1, or a short decimal.
const CONFIDENCES: readonly ((random: Random) => number)[] = [
  (random) => random(),
  (random) => 10 ** (SMALLEST_EXPONENT * random()) * HALF,
  (random) => unitsFrom(HALF, Math.floor(random() * 41) - 20),
  (random) => 1 - 10 ** (-15 * random()) * HALF,
  (random) => Number(random().toPrecision(1 + Math.floor(random() * 15))),
];

const confidenceFrom = (random: Random): number => pick(random, CONFIDENCES)(random);
const isInterior = (confidence: number): boolean => confidence > 0 && confidence < 1;

describe("lossTail", () => {
  it("is Φ⁻¹(1 − confidence) unchanged at and above ½, where 1 − confidence is exact", () => {
    forTrials(SEED, TRIALS, (random) => {
      const confidence = confidenceFrom(random);
      if (!isInterior(confidence) || confidence < HALF) return;
      assert.deepEqual(lossTail(confidence), { z: normalQuantile(1 - confidence), tail: 1 - confidence }, String(confidence));
    });
  });

  it("is −Φ⁻¹(confidence) below ½, the same double wherever 1 − confidence is exact", () => {
    forTrials(SEED, TRIALS, (random) => {
      const confidence = confidenceFrom(random);
      if (!isInterior(confidence) || confidence >= HALF) return;
      const { z, tail } = lossTail(confidence);
      assert.equal(z, -normalQuantile(confidence), String(confidence));
      assert.equal(tail, 1 - confidence, String(confidence));
      if (1 - tail === confidence) assert.equal(z, normalQuantile(tail), `exact complement ${confidence}`);
    });
  });

  it("is finite at every interior confidence, and z = 0 at ½", () => {
    forTrials(SEED, TRIALS, (random) => {
      const confidence = confidenceFrom(random);
      if (isInterior(confidence)) assert.ok(Number.isFinite(lossTail(confidence).z), String(confidence));
    });
    assert.equal(lossTail(Number.MIN_VALUE).z, -normalQuantile(Number.MIN_VALUE));
    assert.equal(lossTail(HALF).z, 0);
  });
});

describe("VAR.PARAM and CVAR at a confidence whose complement rounds (#325)", () => {
  it("answer the exact tail's quantile and shortfall, against mpmath", () => {
    REFERENCES.forEach(([formula, expected, tolerance]) => {
      const value = formulaValue(formula);
      assert.ok(typeof value === "number", `${formula}: ${String(value)}`);
      closeTo(value, expected, tolerance, formula);
    });
  });

  it("tell apart confidences whose complements round to the same double", () => {
    assert.notEqual(formulaValue("=VAR.PARAM({1.04,1.16},6E-17)"), formulaValue("=VAR.PARAM({1.04,1.16},1.6E-16)"));
    assert.notEqual(formulaValue('=CVAR({-1,1},6E-17,"parametric")'), formulaValue('=CVAR({-1,1},1.6E-16,"parametric")'));
  });

  it("keep #NUM! at a confidence of 0, 1 or outside them", () => {
    ["0", "1", "-0.1", "1.1"].forEach((confidence) => {
      assert.equal(formulaValue(`=VAR.PARAM({1,1.01},${confidence})`), "#NUM!", confidence);
      assert.equal(formulaValue(`=CVAR({1,1.01},${confidence},"parametric")`), "#NUM!", confidence);
    });
  });
});
