// POWER.ANOVA and POWER.CHISQ, which Excel and Google Sheets do not have. Checked against statsmodels
// 0.15.0 (fixtures/power-anova-chisq-reference.json, from tests/tools/generate_power_anova_chisq_reference.py),
// the noncentral F and chi-square tails against scipy, the argument rules both ways, and generated
// designs round-tripped: the n or effect size solved for a power gives that power back. Generated cases
// print their seed; rerun one with POWER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, pick } from "./seededRandom.ts";
import { anovaPower, anovaPowerAt, chiSquarePower, type TestDesign } from "../../src/engine/functions/power-analysis-math.ts";
import { cellsAnswer } from "../../src/engine/functions/power-analysis.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { MAX_MIXTURE_TERMS, noncentralChiSquareTail, noncentralFTail, poissonMixture } from "../../src/engine/functions/noncentral-tails-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

// statsmodels' power is good to the last digits; its solved n and effect sizes stop at its root finder's tolerance.
const POWER_TOLERANCE = 1e-12;
const SOLVED_TOLERANCE = 2e-5;
// A lower tail of 2^-53 summed in doubles, checked against scipy's root of its own sum.
const LOWER_TAIL_TOLERANCE = 1e-9;
// The engine bisects to neighbouring doubles; these references are brentq roots of statsmodels' power at a 1e-15 tolerance.
const TIGHT_TOLERANCE = 1e-9;
// A target a few resolution limits above alpha is answered to about this share.
const RESOLVED_TOLERANCE = 1e-6;

/** actual / expected within RESOLVED_TOLERANCE of 1, for answers far below 1 where an absolute tolerance would accept anything near 0. */
const ratioNear = (actual: CellValue, expected: number, label: string): void =>
  assert.ok(typeof actual === "number" && Math.abs(actual / expected - 1) <= RESOLVED_TOLERANCE, `${label}: ${String(actual)} vs ${expected}`);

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

const near = (actual: CellValue | number, expected: number, tolerance: number, label: string): void =>
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `${label}: ${String(actual)} vs ${expected}`,
  );

describe("POWER.ANOVA and POWER.CHISQ against statsmodels", () => {
  referenceCases("power-anova-chisq-reference.json", isPowerCase).forEach(({ formula, expected, solved }) => {
    it(formula, () => near(one(formula), expected, solved ? SOLVED_TOLERANCE : POWER_TOLERANCE, formula));
  });
});

describe("the noncentral F and chi-square upper tails", () => {
  it("answer scipy's ncf.sf and ncx2.sf", () => {
    // scipy 1.18.1.
    near(noncentralFTail(2.5, 3, 20, 5), 0.48364500074473366, POWER_TOLERANCE, "ncf");
    near(noncentralFTail(100, 5, 200, 400), 0.06745746941107639, POWER_TOLERANCE, "ncf far");
    near(noncentralFTail(1.5, 2.5, 7.5, 30.25), 0.999648581201647, POWER_TOLERANCE, "ncf fractional");
    near(noncentralChiSquareTail(2.5, 3, 5), 0.8876623697597634, POWER_TOLERANCE, "ncx2");
    near(noncentralChiSquareTail(10, 4, 100), 0.9999999999993395, POWER_TOLERANCE, "ncx2 near 1");
    near(noncentralChiSquareTail(3, 1, 1e-8), 0.08326451820535372, POWER_TOLERANCE, "ncx2 tiny λ");
    near(noncentralChiSquareTail(60, 9, 35.5), 0.11521006772742529, POWER_TOLERANCE, "ncx2 mid");
  });

  it("are the central tails at no noncentrality, never pass 1, and are NaN past the term budget", () => {
    // scipy 1.18.1: f.sf(3.1, 1, 10) and chi2.sf(3.1, 1); scipy's own ncf.sf answers −0.89 at λ = 0.
    near(noncentralFTail(3.1, 1, 10, 0), 0.10878345933495648, POWER_TOLERANCE, "F λ 0");
    near(noncentralChiSquareTail(3.1, 1, 0), 0.07829229414640966, POWER_TOLERANCE, "χ² λ 0");
    assert.ok(noncentralChiSquareTail(100, 5, 400) <= 1);
    assert.ok(Number.isNaN(noncentralChiSquareTail(1e11, 3, 1e11)));
    near(noncentralChiSquareTail(1e6, 3, 1e6), 0.5003989422804151, POWER_TOLERANCE, "ncx2 large λ");
    assert.equal(noncentralFTail(0, 3, 4, 2), 1);
    assert.ok(Number.isNaN(noncentralFTail(Number.NaN, 3, 4, 2)));
  });

  it("sum the lower tails directly, to their last digits where the upper tail rounds to 1", () => {
    // scipy 1.18.1: ncx2.cdf(chi2.isf(0.05, 1), 1, λ) and ncf.cdf(f.isf(0.05, 1, 18), 1, 18, λ) at the λ where each is 2^-53.
    near(noncentralChiSquareTail(3.8414588206941285, 1, 20 * 2.273969360160563 ** 2, true) / 2 ** -53, 1, LOWER_TAIL_TOLERANCE, "ncx2 cdf");
    near(noncentralFTail(4.413873419170566, 1, 18, 20 * 2.4222404164140725 ** 2, true) / 2 ** -53, 1, LOWER_TAIL_TOLERANCE, "ncf cdf");
    [0.3, 4, 40].forEach((noncentrality) => {
      near(noncentralChiSquareTail(5, 3, noncentrality, true) + noncentralChiSquareTail(5, 3, noncentrality), 1, POWER_TOLERANCE, `χ² ${noncentrality}`);
      near(noncentralFTail(2, 3, 9, noncentrality, true) + noncentralFTail(2, 3, 9, noncentrality), 1, POWER_TOLERANCE, `F ${noncentrality}`);
    });
  });

  it("take at most their budget of terms, are NaN when one fewer does not settle the sum, and stop at the first NaN term", () => {
    const counted = { calls: 0 };
    const tail = { at: (j: number): number => (counted.calls++, 1 - 1 / (j + 2)), rising: true };
    const sum = poissonMixture(tail, 4000);
    assert.ok(Number.isFinite(sum) && counted.calls <= MAX_MIXTURE_TERMS);
    const needed = counted.calls;
    counted.calls = 0;
    assert.ok(Number.isFinite(poissonMixture(tail, 4000, needed)));
    assert.equal(counted.calls, needed);
    assert.ok(Number.isNaN(poissonMixture(tail, 4000, needed - 1)));
    counted.calls = 0;
    assert.ok(Number.isNaN(poissonMixture({ at: () => (counted.calls++, Number.NaN), rising: true }, 4000)));
    assert.equal(counted.calls, 1);
  });

  it("keep the digits rounding drops from tens of thousands of terms", () => {
    assert.equal(poissonMixture({ at: () => 1, rising: true }, 2.5e7), 1);
  });
});

describe("POWER.ANOVA's and POWER.CHISQ's arguments", () => {
  it("answer statsmodels for known designs", () => {
    // statsmodels 0.15.0: FTestAnovaPower().power(0.4, 40, 0.05, k_groups=4), GofChisquarePower().power(0.2, 300, 0.01, n_bins=5).
    near(one("=POWER.ANOVA(0.4, 40, 0.05, , 4)"), 0.49888927755595913, POWER_TOLERANCE, "anova");
    near(one("=POWER.CHISQ(0.2, 300, 0.01, , 5)"), 0.5979327761569092, POWER_TOLERANCE, "chisq");
    near(one("=POWER.ANOVA(0.25, , 0.05, 0.8, 4)"), 178.39709722701812, SOLVED_TOLERANCE, "anova n");
    near(one("=POWER.CHISQ(, 100, 0.05, 0.8, 4)"), 0.33019029730814886, SOLVED_TOLERANCE, "chisq effect");
  });

  it("take 2 groups or bins and alpha 0.05 when left out, and the effect's sign does not matter", () => {
    assert.equal(one("=POWER.ANOVA(0.3, 50)"), one("=POWER.ANOVA(0.3, 50, 0.05, , 2)"));
    assert.equal(one("=POWER.CHISQ(0.3, 50)"), one("=POWER.CHISQ(0.3, 50, 0.05, , 2)"));
    assert.equal(one("=POWER.ANOVA(-0.3, 50, 0.05, , 3)"), one("=POWER.ANOVA(0.3, 50, 0.05, , 3)"));
  });

  it("refuse a count of groups or bins that is not a whole number of at least 2, and an n of k groups or fewer", () => {
    ["1", "2.5", "0", "-3"].forEach((cells) => {
      assert.equal(one(`=POWER.ANOVA(0.3, 50, 0.05, , ${cells})`), "#NUM!", cells);
      assert.equal(one(`=POWER.CHISQ(0.3, 50, 0.05, , ${cells})`), "#NUM!", cells);
    });
    assert.equal(one('=POWER.ANOVA(0.3, 50, 0.05, , "a")'), "#VALUE!");
    assert.equal(one("=POWER.ANOVA(0.3, 4, 0.05, , 4)"), "#NUM!");
    assert.equal(one("=POWER.ANOVA(0.3, 50, 0.05, 0.8, 4)"), "#VALUE!");
    assert.equal(one("=POWER.CHISQ(0.3, , 0.05, 1.2)"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(0, , 0.05, 0.8)"), "#NUM!");
    assert.equal(one("=POWER.ANOVA(NA(), 50)"), "#N/A");
    assert.equal(one("=POWER.ANOVA(0.3, 50, 0.05, , 3, 1)"), "#ERROR!");
  });
});

describe("POWER.ANOVA's and POWER.CHISQ's solves", () => {
  it("solve an effect size at any n, above 1 for an ANOVA, and next to a power of 1", () => {
    // brentq over statsmodels 0.15.0's FTestAnovaPower().power and GofChisquarePower().power.
    near(one("=POWER.ANOVA(, 100000000, , 0.8)"), 0.00028015818139189827, TIGHT_TOLERANCE, "anova large n");
    near(one("=POWER.CHISQ(, 100000000, , 0.8)"), 0.000280158178701358, TIGHT_TOLERANCE, "chisq large n");
    near(one("=POWER.ANOVA(, 4, , 0.8)"), 2.826744633098565, TIGHT_TOLERANCE, "anova above 1");
    // scipy's root of ncx2.cdf and ncf.cdf at the critical value for 2^-53, at n 20.
    near(one("=POWER.CHISQ(, 20, , 1 - 2^-53)"), 2.273969360160563, TIGHT_TOLERANCE, "chisq near 1");
    near(one("=POWER.ANOVA(, 20, , 1 - 2^-53)"), 2.4222404164140725, TIGHT_TOLERANCE, "anova near 1");
  });

  it("answer alpha with no effect, and #NUM! for a power at or below alpha, which every n and effect size already has", () => {
    assert.equal(one("=POWER.ANOVA(0, 50, 0.05, , 3)"), 0.05);
    assert.equal(one("=POWER.CHISQ(0, 50, 0.05, , 3)"), 0.05);
    // The F tail at the computed critical value is a few units past 0.001 here.
    assert.equal(one("=POWER.ANOVA(0, 50, 0.001, , 6)"), 0.001);
    ["POWER.ANOVA", "POWER.CHISQ"].forEach((name) => {
      assert.equal(one(`=${name}(1e-10, , 0.05, 0.05, 5)`), "#NUM!", name);
      assert.equal(one(`=${name}(, 20, 0.05, 0.05, 5)`), "#NUM!", name);
      assert.equal(one(`=${name}(, 20, 0.05, 0.04, 5)`), "#NUM!", name);
    });
  });

  it("round a power next to 1 to 1 at every larger n, and give 1 − 2^-53 back from the effect size solved for it", () => {
    ["POWER.ANOVA", "POWER.CHISQ"].forEach((name) => {
      assert.equal(one(`=${name}(1, 10000000)`), 1, name);
      assert.equal(one(`=${name}(1, 50000000)`), 1, name);
      assert.equal(one(`=${name}(${name}(, 20, , 1 - 2^-53), 20)`), 1 - 2 ** -53, name);
    });
  });

  it("solve an effect size whose noncentrality lies between a doubling the mixture can sum and one past its budget", () => {
    // scipy 1.18.1: brentq of ncf.cdf(f.isf(0.05, 1, 0.3), 1, 0.3, λ) = 0.162, then √(λ / 2.3).
    near(one("=POWER.ANOVA(, 2.3, , 0.838)"), 5441.886878236712, TIGHT_TOLERANCE, "anova");
  });

  it("solve and answer at an n so small that effect² n or λ / n alone would overflow", () => {
    // scipy 1.18.1: brentq of ncx2.sf(chi2.isf(0.05, 1), 1, λ) = 0.8, then √λ / √3e-308; ncx2.sf(chi2.isf(0.05, 1), 1, 6.75).
    near(one("=POWER.CHISQ(, 3e-308, , 0.8)"), 1.6174939988890434e154, TIGHT_TOLERANCE, "effect");
    near(one("=POWER.CHISQ(1.5e154, 3e-308)"), 0.7383022676597948, POWER_TOLERANCE, "power");
  });
});

describe("POWER.ANOVA's and POWER.CHISQ's solves at their limits", () => {
  it("answer #NUM! at once where the F critical value cannot be had, for the power and for an effect size", () => {
    assert.equal(one("=POWER.ANOVA(0.3, 2.001)"), "#NUM!");
    const counted = { calls: 0 };
    const counting = (noncentrality: number, nobs: number, alpha: number, groups: number, miss: boolean): number => (
      counted.calls++,
      anovaPowerAt(noncentrality, nobs, alpha, groups, miss)
    );
    const design: TestDesign = { alpha: 0.05, ratio: 1, alternative: "two-sided" };
    assert.deepEqual(cellsAnswer({ effect: null, nobs: 2.001, power: 0.8 }, design, counting, 2, 4), NUM_ERROR);
    assert.equal(counted.calls, 1);
    assert.ok(typeof cellsAnswer({ effect: null, nobs: 50, power: 0.8 }, design, counting, 2, 4) === "number");
  });

  it("take the critical value from the lower tail for an alpha above one half", () => {
    // scipy 1.18.1: brentq of ncx2.cdf(chi2.isf(1 − 2^-52, 1), 1, λ) and ncf.cdf(f.isf(1 − 2^-52, 1, 18), 1, 18, λ) = 2^-53, then √(λ / 20).
    near(one("=POWER.CHISQ(, 20, 1 - 2^-52, 1 - 2^-53)"), 0.2632768847734156, TIGHT_TOLERANCE, "chisq");
    near(one("=POWER.ANOVA(, 20, 1 - 2^-52, 1 - 2^-53)"), 0.2632768847734158, TIGHT_TOLERANCE, "anova");
  });

  it("refuse a target closer to alpha than the critical value resolves, for n and for an effect size", () => {
    assert.equal(one("=POWER.CHISQ(, 20, 0.2, 0.2 + 2^-54, 3)"), "#NUM!");
    assert.equal(one("=POWER.ANOVA(, 20, 0.1, 0.1 + 2^-54, 4)"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(1e-10, , , 0.05 + 2^-53)"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(, 20, 0.05, 0.05 + 4e-11)"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(, 20, 0.9, 0.9 + 5e-11)"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(0.3, 50, , 0.05)"), "#VALUE!");
  });

  it("answer targets just past the limit, and refuse a design whose computed critical value misses alpha", () => {
    // λ = 2 · gain / (Q(k/2 + 1, c/2) − Q(k/2, c/2)) at c = scipy 1.18.1's chi2.isf(alpha, k), in mpmath; λ² terms are below the tolerance.
    ratioNear(one("=POWER.CHISQ(, 20, 0.05, 0.05 + 1e-10)"), 6.6067369984130035e-6, "just past the limit");
    ratioNear(one("=POWER.CHISQ(, 20, 0.9, 0.9 + 2e-10)"), 1.4179424073940151e-5, "alpha 0.9");
    assert.equal(one("=POWER.CHISQ(, 20, 0.05, 0.05000000006, 5e14)"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(1, 20, 0.05, , 5e14)"), "#NUM!");
    assert.equal(one("=POWER.ANOVA(1e-154, 1e308, 0.9)"), "#NUM!");
    assert.equal(one("=POWER.ANOVA(, 1e308, 0.9, 0.95)"), "#NUM!");
    // At a million groups some n are refused, so a search for n meets them inside its bracket and cannot resolve it.
    assert.equal(one("=POWER.ANOVA(0.0001, , 0.05, 0.050017, 1000000)"), "#NUM!");
  });

  it("search n up to the largest number, and no further", () => {
    // scipy 1.18.1: brentq of ncx2.sf(chi2.isf(0.05, 1), 1, λ) = 0.8, over 2.5e-154²; n 1.96e308 would be needed at 2e-154.
    near(one("=POWER.CHISQ(2.5e-154, , , 0.8)"), 1.2558176814921927e308, TIGHT_TOLERANCE, "finite");
    assert.equal(one("=POWER.CHISQ(2e-154, , , 0.8)"), "#NUM!");
  });

  it("search an ANOVA's n from 2 per group and a goodness-of-fit n from 2: a power those already have is #NUM!", () => {
    assert.equal(one("=POWER.ANOVA(3, , 0.05, 0.5, 4)"), "#NUM!");
    assert.ok(typeof one("=POWER.ANOVA(1, , 0.05, 0.5, 4)") === "number");
    assert.equal(one("=POWER.CHISQ(3, , 0.05, 0.5, 4)"), "#NUM!");
    assert.equal(one("=POWER.ANOVA(3, , , POWER.ANOVA(3, 4))"), "#NUM!");
    assert.equal(one("=POWER.CHISQ(2, , , POWER.CHISQ(2, 2))"), "#NUM!");
  });
});

const SEED = Number(process.env["POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const CELLS = [2, 3, 4, 6, 10];
const ROUND_TRIP = 1e-9;
const NOBS_SPAN = 2000;

describe(`POWER.ANOVA and POWER.CHISQ over generated designs (seed ${SEED})`, () => {
  it("give back the power asked for at the n solved for it, and rise with n and effect size", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [cells, effect, power, alpha] = [pick(random, CELLS), 0.05 + random(), 0.2 + 0.75 * random(), pick(random, [0.01, 0.05, 0.1])];
      const label = `${cells} ${effect} ${power} ${alpha}`;
      (
        [
          ["POWER.ANOVA", anovaPower],
          ["POWER.CHISQ", chiSquarePower],
        ] as const
      ).forEach(([name, powerOf]) => {
        const nobs = one(`=${name}(${effect}, , ${alpha}, ${power}, ${cells})`);
        const smallest = name === "POWER.ANOVA" ? 2 * cells : 2;
        if (powerOf(effect, smallest, alpha, cells) >= power) return assert.equal(nobs, "#NUM!", `${name} ${label}`);
        assert.ok(typeof nobs === "number", `${name} ${label}: ${String(nobs)}`);
        near(powerOf(effect, nobs, alpha, cells), power, ROUND_TRIP, `${name} ${label}`);
        const larger = nobs + 1 + random() * NOBS_SPAN;
        assert.ok(powerOf(effect, larger, alpha, cells) >= powerOf(effect, nobs, alpha, cells), `${name} n ${label}`);
        assert.ok(powerOf(effect * 1.5, nobs, alpha, cells) >= powerOf(effect, nobs, alpha, cells), `${name} effect ${label}`);
      });
    }));
});
