// POWER.TTEST and POWER.PROPORTIONS, which Excel and Google Sheets do not have. Checked against
// statsmodels 0.15.0 (fixtures/power-reference.json, from tests/tools/generate_power_reference.py),
// the argument rules both ways, and generated designs round-tripped: the n or effect size solved for
// a power gives that power back. Generated cases print their seed; rerun one with POWER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom } from "./seededRandom.ts";
import { ALTERNATIVES, SMALLEST_NOBS, normalPower, proportionEffectSize, tTestPower, type TestDesign } from "../../src/engine/functions/power-analysis-math.ts";
import { solvePower } from "../../src/engine/functions/power-solve-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

// statsmodels' power is good to the last digits; its solved n and effect sizes stop at an x tolerance of 1e-5.
const POWER_TOLERANCE = 1e-12;
const SOLVED_TOLERANCE = 2e-5;

const one = (formula: string): CellValue => spilledBeside(formula, [[""]])[0]?.[0] ?? "";

interface PowerCase {
  formula: string;
  expected: number;
  solved: boolean;
}

const isPowerCase = (value: unknown): value is PowerCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "expected") === "number" &&
  typeof Reflect.get(value, "solved") === "boolean";

describe("power and sample size against statsmodels", () => {
  referenceCases("power-reference.json", isPowerCase).forEach(({ formula, expected, solved }) => {
    it(formula, () => {
      const actual = one(formula);
      const tolerance = solved ? SOLVED_TOLERANCE * Math.max(1, Math.abs(expected)) : POWER_TOLERANCE;
      assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= tolerance, `${String(actual)} vs ${expected}`);
    });
  });
});

const near = (formula: string, expected: number, tolerance: number): void => {
  const actual = one(formula);
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= tolerance, `${formula}: ${String(actual)}`);
};

describe("the issue's examples (statsmodels 0.15.0)", () => {
  it("answers the t-test's n, power and effect size", () => {
    near("=POWER.TTEST(0.5, , 0.05, 0.8)", 63.76561019, SOLVED_TOLERANCE);
    near("=POWER.TTEST(0.5, 50, 0.05)", 0.6968934055333847, POWER_TOLERANCE);
    near("=POWER.TTEST(, 50, 0.05, 0.8)", 0.565882, SOLVED_TOLERANCE);
  });

  it("answers the proportions' n and power, from Cohen's h", () => {
    assert.ok(Math.abs(proportionEffectSize(0.12, 0.1) - 0.06398210298605866) <= POWER_TOLERANCE);
    near("=POWER.PROPORTIONS(0.12, 0.10, , 0.05, 0.8)", 3834.596, SOLVED_TOLERANCE * 3834.6);
    near("=POWER.PROPORTIONS(0.12, 0.10, 3000)", 0.6977936186610992, POWER_TOLERANCE);
  });

  it("answers a one-sided power on the wrong side to the last digit of 1, not relative to itself", () => {
    // mpmath gives 1.16e-121 here; scipy's noncentral t answers 3.1e-30, so statsmodels is no reference.
    near('=POWER.TTEST(-10, 10, 0.05, , , "larger")', 0, Number.EPSILON);
  });

  it("solves a negative effect size for the smaller alternative", () => {
    near('=POWER.TTEST(, 1176.72, , 0.9444, , "smaller")', -0.1335170767, SOLVED_TOLERANCE);
  });
});

describe("POWER.TTEST and POWER.PROPORTIONS arguments", () => {
  it("answers the one value left out, defaults filling alpha, ratio and alternative", () => {
    assert.equal(one("=POWER.TTEST(0.5, 50)"), one('=POWER.TTEST(0.5, 50, 0.05, , 1, "two-sided")'));
    assert.equal(one("=POWER.PROPORTIONS(0.12, 0.10, 3000)"), one("=POWER.PROPORTIONS(0.12, 0.10, 3000, 0.05)"));
    assert.equal(one('=POWER.TTEST(0.5, 50, , , , "LARGER")'), one('=POWER.TTEST(0.5, 50, , , , "larger")'));
  });

  it("is #VALUE! unless exactly one value is left out, or for an unknown alternative", () => {
    [
      "=POWER.TTEST(0.5)",
      "=POWER.TTEST(0.5, 50, 0.05, 0.8)",
      "=POWER.TTEST(, , 0.05, 0.8)",
      "=POWER.PROPORTIONS(0.1, 0.2)",
      "=POWER.PROPORTIONS(0.1, 0.2, 50, , 0.8)",
    ].forEach((formula) => assert.equal(one(formula), "#VALUE!", formula));
    assert.equal(one('=POWER.TTEST(0.5, 50, , , , "both")'), "#VALUE!");
    assert.equal(one('=POWER.TTEST("x", 50)'), "#VALUE!");
  });

  it("is #NUM! for a level, power, ratio, n or proportion out of range", () => {
    [
      "=POWER.TTEST(0.5, 50, 0)",
      "=POWER.TTEST(0.5, 50, 1)",
      "=POWER.TTEST(0.5, , 0.05, 1)",
      "=POWER.TTEST(0.5, , 0.05, 0)",
      "=POWER.TTEST(0.5, 50, , , 0)",
      "=POWER.TTEST(0.5, 0)",
      "=POWER.TTEST(0.5, 1)",
      "=POWER.PROPORTIONS(1.1, 0.5, 50)",
      "=POWER.PROPORTIONS(0.5, -0.1, 50)",
    ].forEach((formula) => assert.equal(one(formula), "#NUM!", formula));
  });

  it("is #NUM! when so few degrees of freedom put the critical value past the largest number", () => {
    // ν = 0.01's critical value at 5e-7 is near 5e598 (mpmath); scipy's t.isf answers 6.7e152, whose
    // own tail is far from 5e-7, so statsmodels' power there is not a reference.
    assert.equal(one("=POWER.TTEST(0.5, 1.005, 1E-6)"), "#NUM!");
    assert.equal(typeof one("=POWER.TTEST(0.5, 1.01, 0.05)"), "number");
  });

  it("is #NUM! where a power cannot be reached or 2 per group already has it", () => {
    [
      "=POWER.TTEST(0, , 0.05, 0.8)",
      '=POWER.TTEST(-0.5, , 0.05, 0.8, , "larger")',
      '=POWER.TTEST(0.5, , 0.05, 0.8, , "smaller")',
      "=POWER.TTEST(10, , 0.05, 0.8)",
      "=POWER.TTEST(0.5, , 0.05, 0.04)",
      "=POWER.TTEST(, 50, 0.05, 0.04)",
      "=POWER.PROPORTIONS(0.5, 0.5, , 0.05, 0.8)",
    ].forEach((formula) => assert.equal(one(formula), "#NUM!", formula));
  });

  it("answers an error argument as it is", () => {
    assert.equal(one("=POWER.TTEST(1/0, 50)"), "#DIV/0!");
    assert.equal(one("=POWER.TTEST(0.5, 50, NA())"), "#N/A");
    assert.equal(one("=POWER.PROPORTIONS(0.1, 0.2, , , 1/0)"), "#DIV/0!");
  });
});

const SEED = Number(process.env["POWER_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 60;
const ROUND_TRIP_TOLERANCE = 1e-9;
const LEVELS: [number, ...number[]] = [0.01, 0.05, 0.1];
const RATIOS: [number, ...number[]] = [0.5, 1, 2, 3];

describe(`power over generated designs (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const pick = <T>(values: readonly [T, ...T[]]): T => values[Math.floor(random() * values.length)] ?? values[0];
  const draws = Array.from({ length: GENERATED }, () => {
    const design: TestDesign = { alpha: pick(LEVELS), ratio: pick(RATIOS), alternative: pick(ALTERNATIVES) };
    const side = design.alternative === "smaller" ? -1 : 1;
    return { design, effect: side * (0.05 + random()), nobs: 3 + random() * 500, target: design.alpha + (1 - design.alpha) * (0.05 + 0.9 * random()) };
  });

  [
    { name: "t-test", powerOf: tTestPower },
    { name: "normal test", powerOf: normalPower },
  ].forEach(({ name, powerOf }) => {
    it(`the ${name}'s solved n gives back the power`, () =>
      draws.forEach(({ design, effect, target }) => {
        const nobs = solvePower({ effect, nobs: null, power: target }, design, powerOf);
        if (typeof nobs !== "number") return assert.ok(powerOf(effect, SMALLEST_NOBS, design) >= target, `${JSON.stringify(design)} ${effect} ${target}`);
        return assert.ok(Math.abs(powerOf(effect, nobs, design) - target) <= ROUND_TRIP_TOLERANCE, `${JSON.stringify(design)} ${effect} ${target}`);
      }));

    it(`the ${name}'s solved effect size gives back the power, on the alternative's side`, () =>
      draws.forEach(({ design, nobs, target }) => {
        const effect = solvePower({ effect: null, nobs, power: target }, design, powerOf);
        assert.ok(typeof effect === "number", `${JSON.stringify(design)} ${nobs} ${target}`);
        assert.ok(design.alternative === "smaller" ? effect < 0 : effect > 0);
        assert.ok(Math.abs(powerOf(effect, nobs, design) - target) <= ROUND_TRIP_TOLERANCE, `${JSON.stringify(design)} ${nobs} ${target}`);
      }));

    it(`the ${name}'s power rises with n and with the effect, from alpha up`, () =>
      draws.forEach(({ design, effect, nobs }) => {
        const at = powerOf(effect, nobs, design);
        assert.ok(at > design.alpha - POWER_TOLERANCE && at <= 1);
        assert.ok(powerOf(effect, nobs * 2, design) >= at - POWER_TOLERANCE);
        assert.ok(powerOf(effect * 2, nobs, design) >= at - POWER_TOLERANCE);
        assert.ok(Math.abs(powerOf(0, nobs, design) - design.alpha) <= 1e-9);
      }));
  });
});
