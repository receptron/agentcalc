// The incomplete beta when the second shape is tiny and the answer small (#360): expanded in that shape
// instead of found as 1 − (something near 1). Reference values are mpmath's at 50 digits.
// The generated check compares a = 1 and a = 2 with their closed forms; rerun with TINY_BETA_SEED=<seed>.
// Its tolerance is the worst case, where the expansion hands over to the usual evaluation.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { digamma, tinyShapeTail, trigamma } from "../../src/engine/functions/tinyShapeBeta.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { closeTo } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";

/** I_x(a, b), given x as its distance y from 1. */
const betaBelow = (y: number, a: number, b: number): number => regularizedBetaFromLogs(Math.log1p(-y), Math.log(y), a, b);

describe("digamma and trigamma", () => {
  it("match mpmath", () => {
    const expected: [number, number, number][] = [
      [0.5, -1.9635100260214235, 4.934802200544679],
      [1, -0.5772156649015329, 1.6449340668482264],
      [2.5, 0.7031566406452432, 0.49035775610023485],
      [10, 2.251752589066721, 0.10516633568168575],
      [123.4, 4.8113737751162775, 0.008136651610865263],
    ];
    expected.forEach(([x, psi, psiPrime]) => {
      closeTo(digamma(x), psi, 1e-14, `digamma(${x})`);
      closeTo(trigamma(x), psiPrime, 1e-14, `trigamma(${x})`);
    });
  });
});

describe("BETA.DIST with a tiny second shape", () => {
  it("keeps the small answer's digits", () => {
    closeTo(Number(formulaValue("=BETA.DIST(0.99,2,1E-10,TRUE)")), 3.6151701853836226e-10, 1e-13, "b = 1e-10");
    closeTo(Number(formulaValue("=BETA.DIST(0.9,1,1E-12,TRUE)")), 2.302585092991395e-12, 1e-13, "b = 1e-12");
    // x in a cell: a literal keeps only 15 of its digits.
    closeTo(Number(valueBelow([[0.9999999999999999]], "=BETA.DIST(A1,1,1E-300,TRUE)")), 3.6736800569677103e-299, 1e-13, "b = 1e-300");
  });

  it("for other first shapes", () => {
    closeTo(betaBelow(0.001, 0.5, 1e-9), 8.293549416461879e-9, 1e-12, "a = 0.5");
    closeTo(betaBelow(0.05, 7, 3e-8), 2.4833776390255297e-8, 1e-12, "a = 7");
    closeTo(betaBelow(0.00001, 30000, 1e-15), 9.056852946130844e-16, 1e-12, "a = 30000");
  });

  it("leaves a shape that is not tiny, or an x outside the tail, to the usual evaluation", () => {
    assert.equal(tinyShapeTail(0.1, Math.log(0.1), 2, 0.5, true), null);
    assert.equal(tinyShapeTail(0.6, Math.log(0.6), 1, 1e-12, true), null);
    assert.equal(tinyShapeTail(0.1, Math.log(0.1), 20, 1e-12, false), null);
    assert.equal(tinyShapeTail(0.1, Math.log(0.1), 90, 1e-12, true), null);
  });
});

const HANDOVER_TOLERANCE = 1e-9;
const baseSeed = Number(process.env["TINY_BETA_SEED"] ?? Date.now() % 1_000_000);

describe(`closed forms for a = 1 and a = 2 (seed ${baseSeed})`, () => {
  it("I_x(1, b) = 1 − y^b and I_x(2, b) = 1 − y^b (1 + b(1 − y))", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const b = 10 ** (-300 + 296 * random());
      const a = random() < 0.5 ? 1 : 2;
      const y = (1 / (a + 2)) * 10 ** (-15 * random());
      const exact = a === 1 ? -Math.expm1(b * Math.log(y)) : -Math.expm1(b * Math.log(y) + Math.log1p(b * (1 - y)));
      closeTo(betaBelow(y, a, b), exact, HANDOVER_TOLERANCE, `seed ${baseSeed}: a ${a}, b ${b}, y ${y}`);
    });
  });
});

describe("the small-x side", () => {
  it("needs no expansion: nothing cancels there", () => {
    closeTo(Number(formulaValue("=BETA.DIST(0.3,2,1E-12,TRUE)")), 5.6674943938775766e-14, 1e-13, "x = 0.3");
    closeTo(Number(formulaValue("=BETA.DIST(0.01,0.5,1E-200,TRUE)")), 2.0067069546215117e-201, 1e-13, "b = 1e-200");
  });
});

describe("a tiny first shape as well", () => {
  it("answers b / a without overflowing ψ′(a)", () => {
    closeTo(betaBelow(0.01, 1e-160, 1e-200), 1e-40, 1e-12, "a = 1e-160");
    closeTo(betaBelow(0.013819063906901505, 1e-180, 1e-263), 1e-83, 1e-12, "a = 1e-180");
  });
});

describe("past the turning point of the usual evaluation", () => {
  it("takes the expansion for a large first shape, where the continued fraction is slow", () => {
    closeTo(betaBelow(1e-7, 1e7, 1e-12), 2.1938393439574413e-13, 1e-12, "a = 1e7");
    closeTo(betaBelow(1e-12, 1e12, 1e-12), 2.1938393439574474e-13, 1e-12, "a·y = 1");
    closeTo(betaBelow(5e-12, 1e12, 1e-12), 1.148295591264534e-15, 1e-11, "a·y = 5");
  });
});

// Taken by symmetry from the expansion in the second shape: relative error, in units of EPSILON, up to its narrow shape cap.
const ROUTE_RELATIVE_EPSILONS = 2;
const EXPANSION_SHAPE_CAP = 1e-7;

interface TinyFirstShapeCase {
  a: number;
  b: number;
  x: number;
  value: string;
}

const isTinyFirstShapeCase = (value: unknown): value is TinyFirstShapeCase =>
  typeof value === "object" &&
  value !== null &&
  ["a", "b", "x"].every((key) => typeof Reflect.get(value, key) === "number") &&
  typeof Reflect.get(value, "value") === "string";

const tinyFirstShapeBeta = ({ a, b, x }: TinyFirstShapeCase): number => regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), a, b);

describe("a tiny first shape below the turning point (fixtures/tiny-first-shape-beta-reference.json)", () => {
  const cases = referenceCases("tiny-first-shape-beta-reference.json", isTinyFirstShapeCase);

  it("never passes 1, within the expansion's shape cap or past it", () => {
    cases.forEach((reference) => assert.ok(tinyFirstShapeBeta(reference) <= 1, `${JSON.stringify(reference)}: ${tinyFirstShapeBeta(reference)}`));
  });

  it("matches mpmath up to the expansion's shape cap", () => {
    cases
      .filter(({ a }) => a <= EXPANSION_SHAPE_CAP)
      .forEach((reference) => {
        const expected = Number(reference.value);
        const answer = tinyFirstShapeBeta(reference);
        assert.ok(Math.abs(answer - expected) <= ROUTE_RELATIVE_EPSILONS * Number.EPSILON * expected, `${JSON.stringify(reference)}: ${answer}`);
      });
  });

  it("answers 1 in BETA.DIST where the issue saw a value above it", () => {
    assert.equal(formulaValue("=BETA.DIST(1E-300,1E-300,2,TRUE)"), 1);
    assert.equal(formulaValue("=BETA.DIST(0.1,1E-300,2,TRUE)"), 1);
  });

  it("keeps the correctly rounded answer just past the shape cap", () => {
    assert.equal(formulaValue("=BETA.DIST(0.075,1.63E-5,8,TRUE)"), 0.9999923714933607);
  });
});
