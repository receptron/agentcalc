// GAMMA, PERMUTATIONA and BINOM.DIST.RANGE (#335), against Microsoft's examples.
// The generated checks: Γ(x+1) = x·Γ(x); Γ(x)·Γ(1−x) = π/sin(πx); BINOM.DIST.RANGE is the difference
// of two cumulative BINOM.DIST values; PERMUTATIONA is the exact power. Rerun with GAMMARANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { binomialRange, gammaOf, permutationsWithRepetition } from "../../src/engine/functions/gamma-range-math.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const baseSeed = Number(process.env["GAMMARANGE_SEED"] ?? Date.now() % 1_000_000);

const close = (actual: unknown, expected: number, tolerance = 1e-3): void =>
  assert.ok(Math.abs(Number(actual) - expected) <= tolerance, `${String(actual)} vs ${expected}`);

describe("GAMMA", () => {
  it("answers Microsoft's examples, and whole numbers exactly", () => {
    close(formulaValue("=GAMMA(2.5)"), 1.329);
    close(formulaValue("=GAMMA(-3.75)"), 0.268);
    assert.equal(formulaValue("=GAMMA(5)"), 24);
    assert.equal(formulaValue("=GAMMA(1)"), 1);
  });

  it("keeps its digits close to 0", () => {
    close(formulaValue("=GAMMA(1E-10)"), 9999999999.42278, 1e-3);
    close(formulaValue("=GAMMA(1E-50)"), 1e50, 1e36);
    close(formulaValue("=GAMMA(-1E-10)"), -10000000000.5772, 1e-3);
  });

  it("is #NUM! at 0, the negative integers and past the largest value", () => {
    ["=GAMMA(0)", "=GAMMA(-2)", "=GAMMA(172)"].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
    assert.equal(formulaValue('=GAMMA("a")'), "#VALUE!");
  });
});

describe("PERMUTATIONA", () => {
  it("is number^chosen, truncated, and #NUM! for a negative", () => {
    assert.equal(formulaValue("=PERMUTATIONA(3,2)"), 9);
    assert.equal(formulaValue("=PERMUTATIONA(2,2)"), 4);
    assert.equal(permutationsWithRepetition(3.9, 2.9), 9);
    assert.equal(permutationsWithRepetition(0, 0), 1);
    assert.equal(String(permutationsWithRepetition(-1, 2)), "#NUM!");
    assert.equal(permutationsWithRepetition(0, 3), 0);
    assert.equal(String(permutationsWithRepetition(2147483647, 1)), "#NUM!");
    [Number.NaN, Number.POSITIVE_INFINITY].forEach((chosen) => assert.equal(String(permutationsWithRepetition(2, chosen)), "#NUM!"));
    [0, 1].forEach((number) => assert.equal(String(permutationsWithRepetition(number, Number.NaN)), "#NUM!"));
    assert.equal(String(permutationsWithRepetition(1, Number.POSITIVE_INFINITY)), "#NUM!");
  });

  it("is the exact power rounded once", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const [number, chosen] = [Math.floor(random() * 1000), Math.floor(random() * 120)];
      const exact = Number(BigInt(number) ** BigInt(chosen));
      const expected = Number.isFinite(exact) ? exact : "#NUM!";
      assert.equal(String(permutationsWithRepetition(number, chosen)), String(expected), `seed ${baseSeed}: ${number}, ${chosen}`);
    });
  });
});

describe("BINOM.DIST.RANGE", () => {
  it("answers Microsoft's examples", () => {
    close(formulaValue("=BINOM.DIST.RANGE(60,0.75,48)"), 0.084);
    close(formulaValue("=BINOM.DIST.RANGE(60,0.75,45,50)"), 0.524);
  });

  it("answers a range over millions of trials at once", () => {
    const started = Date.now();
    close(binomialRange(10_000_000, 0.5, 0, 10_000_000), 1, 1e-12);
    close(binomialRange(10_000_000, 0.5, 0, 5_000_000), 0.5 + Number(formulaValue("=BINOM.DIST(5000000,10000000,0.5,FALSE)")) / 2, 1e-8);
    assert.ok(Date.now() - started < 200);
  });

  it("never passes 1, the whole range included", () => {
    assert.equal(binomialRange(10, 0.5, 0, 10), 1);
    Array.from({ length: 60 }, (_, index) => index + 1).forEach((trials) =>
      [0.1, 0.3, 0.5, 0.7, 0.9].forEach((p) => assert.ok(Number(binomialRange(trials, p, 0, trials)) <= 1, `${trials} ${p}`)),
    );
  });

  it("is #NUM! outside its domain", () => {
    [binomialRange(60, 0.75, 50, 45), binomialRange(60, 1.1, 1), binomialRange(10, 0.5, 11), binomialRange(-1, 0.5, 0)].forEach((value) =>
      assert.equal(String(value), "#NUM!"),
    );
  });
});

describe(`identities (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);

  it("Γ(x+1) = x·Γ(x), and Γ(x)·Γ(1−x) = π/sin(πx)", () => {
    Array.from({ length: 500 }).forEach(() => {
      const x = 0.05 + random() * 20;
      const [here, next] = [Number(gammaOf(x)), Number(gammaOf(x + 1))];
      assert.ok(Math.abs(next - x * here) <= 1e-9 * Math.abs(next), `seed ${baseSeed}: ${x}`);
      const y = random() * 0.98 + 0.01;
      const reflected = Number(gammaOf(y)) * Number(gammaOf(1 - y));
      assert.ok(Math.abs(reflected - Math.PI / Math.sin(Math.PI * y)) <= 1e-9 * Math.abs(reflected), `seed ${baseSeed}: ${y}`);
    });
  });

  it("BINOM.DIST.RANGE is a difference of cumulative BINOM.DIST", () => {
    Array.from({ length: 200 }).forEach(() => {
      const trials = 1 + Math.floor(random() * 40);
      const p = Number(random().toFixed(3));
      const low = Math.floor(random() * (trials + 1));
      const high = low + Math.floor(random() * (trials - low + 1));
      const below = low === 0 ? 0 : Number(formulaValue(`=BINOM.DIST(${low - 1},${trials},${p},TRUE)`));
      const expected = Number(formulaValue(`=BINOM.DIST(${high},${trials},${p},TRUE)`)) - below;
      assert.ok(Math.abs(Number(binomialRange(trials, p, low, high)) - expected) <= 1e-9, `seed ${baseSeed}: ${trials} ${p} ${low} ${high}`);
    });
  });
});
