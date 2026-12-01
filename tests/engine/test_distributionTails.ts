// A distribution's tail near the largest number is its limit, 0 or 1, where the calculation of z²
// or of the t distribution's beta overflowed; a t with a large df follows the normal. The generated checks draw z and t from moderate up to
// the largest number, and scale Z.TEST's data near it. Rerun with TAILS_SEED=<seed>.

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

  it("keeps the errors it had", () => {
    assert.equal(formulaValue("=Z.TEST({1E308,1E308},-1E308)"), "#DIV/0!");
    assert.equal(formulaValue("=Z.TEST({5},1)"), "#DIV/0!");
    assert.equal(formulaValue("=Z.TEST({1,2,3},2,-1)"), "#NUM!");
    assert.equal(formulaValue("=STANDARDIZE(1E308,-1000,0.5)"), "#NUM!");
  });
});

const baseSeed = Number(process.env.TAILS_SEED ?? Date.now() % 1_000_000);
const GENERATED_CASES = 150;
const LEAST_TAIL_EXPONENT = 2;
const LARGEST_EXPONENT = 308;
const NORMAL_TOLERANCE = 1e-12;
const SCALES = [1e300, 1e305, 1e307, 1.5e308];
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

  it("the t distribution with a df near the largest number is the normal", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const t = (random() * 2 - 1) * 8;
      const df = largeMagnitude(random);
      const student = formulaValue(`=T.DIST(${t},${df},TRUE)`);
      const normal = formulaValue(`=NORM.S.DIST(${t},TRUE)`);
      assert.ok(
        typeof student === "number" && typeof normal === "number" && Math.abs(student - normal) < NORMAL_TOLERANCE + 1 / df,
        `seed ${baseSeed}: t ${t}, df ${df}`,
      );
    });
  });

  it("Z.TEST does not change when its data and x are scaled near the largest number", () => {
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
