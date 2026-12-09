// A distribution's tail near the largest number is its limit, 0 or 1, where the calculation of z²
// or of the t distribution's beta overflowed; a t with a large df follows the normal. The generated
// checks draw z and t from moderate up to the largest number, and scale Z.TEST's data near it and
// near the smallest number. Rerun with TAILS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { regularizedGammaLower, regularizedGammaUpper } from "../../src/engine/functions/special-functions.ts";
import { studentUpperTail } from "../../src/engine/functions/distribution-math.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("the incomplete gamma function at infinity", () => {
  it("is its limit", () => {
    assert.equal(regularizedGammaUpper(0.5, Number.POSITIVE_INFINITY), 0);
    assert.equal(regularizedGammaLower(0.5, Number.POSITIVE_INFINITY), 1);
    assert.equal(regularizedGammaUpper(3, Number.POSITIVE_INFINITY), 0);
  });

  it("is as before for a finite x", () => {
    assert.equal(regularizedGammaUpper(0.5, 0), 1);
    assert.ok(Math.abs(regularizedGammaUpper(1, 2) - Math.exp(-2)) < 1e-15);
    assert.ok(Math.abs(regularizedGammaLower(1, 2) - (1 - Math.exp(-2))) < 1e-15);
  });
});

describe("a tail near the largest number", () => {
  it("is the normal distribution's limit, where it was #NUM!", () => {
    const cases: [string, number][] = [
      ["=NORMSDIST(1E308)", 1],
      ["=NORMSDIST(-1E308)", 0],
      ["=NORM.S.DIST(1E308,TRUE)", 1],
      ["=NORM.S.DIST(-1E200,TRUE)", 0],
      ["=NORM.DIST(1E308,0,1,TRUE)", 1],
      ["=NORM.DIST(1,0,1E-308,TRUE)", 1],
      ["=GAUSS(1E308)", 0.5],
      ["=GAUSS(-1E308)", -0.5],
    ];
    cases.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));
  });

  it("is the normal's value for a large df, where the beta lost its digits", () => {
    assert.equal(formulaValue("=T.DIST(-7.9,6E283,TRUE)"), formulaValue("=NORM.S.DIST(-7.9,TRUE)"));
    assert.equal(formulaValue("=T.DIST(7.494046371430159,1.04E88,TRUE)"), formulaValue("=NORM.S.DIST(7.494046371430159,TRUE)"));
  });

  it("is the t distribution's limit with a df near the largest number", () => {
    assert.equal(formulaValue("=T.DIST(1E308,1E308,TRUE)"), 1);
    assert.equal(formulaValue("=T.DIST.RT(1E300,1E308)"), 0);
    assert.equal(formulaValue("=T.DIST.2T(1E300,1E308)"), 0);
    assert.equal(studentUpperTail(-1e308, 1e308), 1);
  });

  it("is Z.TEST's probability for data near the largest number", () => {
    assert.equal(formulaValue("=Z.TEST({1E308,1E308,-5},1E308)"), formulaValue("=Z.TEST({1,1,0},1)"));
    assert.equal(formulaValue("=Z.TEST({1,2,3},1E308)"), 1);
    assert.equal(formulaValue("=Z.TEST({1,2,3},-1E308)"), 0);
  });

  it("is Z.TEST's probability for data whose variance underflows, where it was #DIV/0!", () => {
    assert.equal(formulaValue("=Z.TEST({1E-200,2E-200,3E-200},2E-200)"), 0.5);
    const tiny = Number(formulaValue("=Z.TEST({1E-200,2E-200,3E-200,7E-200},2.5E-200)"));
    assert.ok(Math.abs(tiny - Number(formulaValue("=Z.TEST({1,2,3,7},2.5)"))) < NORMAL_TOLERANCE, String(tiny));
    assert.equal(formulaValue("=Z.TEST({0,1E-320},0)"), formulaValue("=Z.TEST({0,1},0)"));
    assert.equal(formulaValue("=Z.TEST({1E-200,1E-200},0)"), "#DIV/0!");
    assert.equal(formulaValue("=Z.TEST({1E-200,2E-200},1)"), 1);
    assert.equal(formulaValue("=Z.TEST({1E-200,2E-200},-1)"), 0);
    assert.equal(formulaValue("=Z.TEST({1E-200,2E-200,4E-200},1E-200,1)"), 0.5);
  });

  it("keeps the errors it had", () => {
    assert.equal(formulaValue("=Z.TEST({1E308,1E308},-1E308)"), "#DIV/0!");
    assert.equal(formulaValue("=Z.TEST({5},1)"), "#DIV/0!");
    assert.equal(formulaValue("=Z.TEST({1,2,3},2,-1)"), "#NUM!");
    assert.equal(formulaValue("=STANDARDIZE(1E308,-1000,0.5)"), "#NUM!");
  });
});

const baseSeed = Number(process.env["TAILS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 150;
const LEAST_TAIL_EXPONENT = 2;
const LARGEST_EXPONENT = 308;
const NORMAL_TOLERANCE = 1e-12;
const LARGEST_MODERATE_T = 8;
const LEAST_LARGE_DF_EXPONENT = 8;
const EXPANSION_TOLERANCE = 1e-10;
const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** P(T > t) by the t tail's asymptotic expansion in 1/ν up to 1/ν², around the normal tail Q(t) (read
 *  as NORM.S.DIST at −t, which does not cancel the way 1 − Φ(t) does): Q(t) + φ(t)·((t³ + t)/4ν + (5t⁷ + 16t⁵ + 3t³ − 3t)/96ν²). */
function expandedUpperTail(t: number, df: number): number {
  const normalTail = Number(formulaValue(`=NORM.S.DIST(${-t},TRUE)`));
  const density = Math.exp(-0.5 * t * t) / SQRT_2PI;
  const first = (t ** 3 + t) / (4 * df);
  const second = (5 * t ** 7 + 16 * t ** 5 + 3 * t ** 3 - 3 * t) / (96 * df * df);
  return normalTail + density * (first + second);
}
const SCALES = [1e300, 1e305, 1e307, 1.5e308, 1e-150, 1e-160, 1e-200, 1e-300];
const SMALL_VALUES = ["-1", "-0.5", "0", "0.25", "0.75", "1"];

/** A magnitude from 10² up to 10³⁰⁸, evenly in its exponent. */
const largeMagnitude = (random: () => number): number => 10 ** (LEAST_TAIL_EXPONENT + random() * (LARGEST_EXPONENT - LEAST_TAIL_EXPONENT));

describe(`tails and scale (seed ${baseSeed})`, () => {
  it("a z or t far out is the tail's limit", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const z = largeMagnitude(random) * (random() < 0.5 ? -1 : 1);
      const expected = z > 0 ? 1 : 0;
      assert.equal(formulaValue(`=NORM.S.DIST(${z},TRUE)`), expected, `seed ${baseSeed}: NORM.S.DIST(${z})`);
      assert.equal(formulaValue(`=T.DIST(${z},${pick(random, ["1E10", "1E308"])},TRUE)`), expected, `seed ${baseSeed}: T.DIST(${z})`);
    });
  });

  it("the t distribution with a df from 1E8 up is its asymptotic expansion", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const t = (random() * 2 - 1) * LARGEST_MODERATE_T;
      const df = 10 ** (LEAST_LARGE_DF_EXPONENT + random() * (LARGEST_EXPONENT - LEAST_LARGE_DF_EXPONENT));
      const student = formulaValue(`=T.DIST.RT(${t},${df})`);
      const expected = expandedUpperTail(t, df);
      assert.ok(
        typeof student === "number" && Math.abs(student - expected) <= EXPANSION_TOLERANCE * expected,
        `seed ${baseSeed}: t ${t}, df ${df}: ${String(student)} vs ${expected}`,
      );
    });
  });

  it("Z.TEST does not change when its data and x are scaled near the largest or the smallest number", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const values = Array.from({ length: 3 + Math.floor(random() * 4) }, () => Number(pick(random, SMALL_VALUES)));
      const x = Number(pick(random, SMALL_VALUES));
      const scale = pick(random, SCALES);
      const small = formulaValue(`=Z.TEST({${values.join(",")}},${x})`);
      const large = formulaValue(`=Z.TEST({${values.map((value) => value * scale).join(",")}},${x * scale})`);
      if (typeof small !== "number") return assert.equal(large, small, `seed ${baseSeed}: ${values.join(",")} / ${x}`);
      assert.ok(
        typeof large === "number" && Math.abs(large - small) < NORMAL_TOLERANCE,
        `seed ${baseSeed}: ${values.join(",")} / ${x} × ${scale}: ${String(large)} vs ${small}`,
      );
    });
  });
});
