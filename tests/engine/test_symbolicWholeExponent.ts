// INTEG.TEXT reads an exponent as a whole power only where the engine computes that whole number too (#419): one that
// is exactly whole but not as the engine has it can leave the body without a value at a negative base, so a text with
// one there would answer for another body. Rerun the generated check with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepsWhole, keptWhole } from "../../src/engine/functions/symbolic-float.ts";
import { fraction } from "../../src/engine/functions/rational-polynomial-math.ts";
import { baseSeed, derivativeMatches, integralOf, valueAt } from "./symbolicIntegralChecks.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// Exactly whole, but the engine's value is not: 2 + 0.1 + 0.2 − 0.3 is 2.0000000000000004 there.
const OFF_TWO = "(2+0.1+0.2-0.3)";
const OFF_ONE = "(3*0.1/0.1-2)";
// Exactly whole and whole to the engine too.
const KEPT_ONE = "(1+0.1+0.2-0.3)";
const KEPT_TWO = "(6/3)";

const SHAPES: readonly ((exponent: string) => string)[] = [
  (e) => `x^${e}`,
  (e) => `POWER(x,${e})`,
  (e) => `x^${e}*EXP(x)`,
  (e) => `x^${e}*LN(x+3)`,
  (e) => `POWER(x,${e})*SIN(x)`,
  (e) => `1/(x^${e}+1)`,
  (e) => `(x-1)^${e}`,
  (e) => `(x+1)^${e}*EXP(x)`,
  (e) => `SIN(x)^${e}`,
  (e) => `SIN(x)^${e}*COS(x)`,
  (e) => `SEC(x)^${e}`,
  (e) => `2*x*(x^2-4)^${e}`,
  (e) => `1/x^${e}`,
];
const POINTS = [-2.5, -1, -0.5, 0.5, 1.5, 2.5];

/** Whether the text, re-entered, has no value wherever the body has none, and F' = f wherever it has. */
function answersForTheBody(body: string, text: string): boolean {
  return POINTS.every((at) => {
    const bodyValue = valueAt(body, at);
    return typeof bodyValue === "number" ? derivativeMatches(body, text, at) : typeof valueAt(text, at) !== "number";
  });
}

describe("keepsWhole", () => {
  it("keeps an exponent that is not whole, and one whole to the engine too", () => {
    assert.ok(keepsWhole(fraction(5n, 2n), 2.5));
    assert.ok(keepsWhole(fraction(2n), 2));
    assert.ok(keepsWhole(fraction(-3n), -3));
    assert.ok(keepsWhole(fraction(0n), 0));
    assert.ok(keepsWhole(fraction(1n, 3n), 1 / 3));
  });

  it("refuses a whole exponent the engine computes off the whole number, as another one, or not at all", () => {
    assert.ok(!keepsWhole(fraction(2n), 2.0000000000000004));
    assert.ok(!keepsWhole(fraction(1n), 0.9999999999999999));
    assert.ok(!keepsWhole(fraction(2n), 3));
    assert.ok(!keepsWhole(fraction(-1n), Number.NaN));
    assert.ok(!keepsWhole(fraction(2n), null));
  });

  it("keptWhole passes the exponent where it keeps, and null where it does not or none was read", () => {
    const two = fraction(2n);
    assert.equal(keptWhole(two, 2), two);
    assert.equal(keptWhole(two, 2.0000000000000004), null);
    assert.equal(keptWhole(null, 2), null);
  });
});

describe("INTEG.TEXT of a power whose exponent is whole exactly but not as the engine computes it (#419)", () => {
  it("answers no text where x cancels from the exponent unproven, so the engine's value is not known", () => {
    const cancelling = "(2+x-x)";
    [`x^${cancelling}`, `POWER(x,${cancelling})*SIN(x)`, `SIN(x)^${cancelling}`].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("answers no text where a proven x - x leaves an exponent off by a step", () => {
    const offByAStep = "(2+0.1+0.2-0.3+(x-x))";
    [`x^${offByAStep}`, `POWER(x,${offByAStep})*SIN(x)`, `SIN(x)^${offByAStep}`].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("keeps an outer exponent the engine has whole though a constant power inside it is not", () => {
    assert.equal(integralOf("x^(1^(2+0.1+0.2-0.3)+1)"), "1/3*x^3");
  });

  it("checks a power whose base or exponent mentions x though it reduces to a constant", () => {
    ["(x-x-1)^(2+0.1+0.2-0.3)", "POWER(-2,2+0.1+0.2-0.3+(x-x))", "(x-x+2)^(2+0.1+0.2-0.3)", "POWER(2,2+0.1+0.2-0.3+(x-x))"].forEach((body) =>
      assert.equal(integralOf(body), "#N/A", body),
    );
  });

  it("refuses the off exponent in a secant factor and in a substituted reciprocal power", () => {
    ["x*SEC(x)^(2+0.1+0.2-0.3)", "2*x*(x^2-4)^(-1+(0.1+0.2-0.3)*256)"].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("answers no text for the issue's bodies, by ^ and by POWER", () => {
    SHAPES.forEach((shape) => assert.equal(integralOf(shape(OFF_TWO)), "#N/A", shape(OFF_TWO)));
    [(e: string) => `x^${e}`, (e: string) => `POWER(x,${e})*SIN(x)`].forEach((shape) => assert.equal(integralOf(shape(OFF_ONE)), "#N/A", shape(OFF_ONE)));
  });

  it("still reads an exponent whole to the engine as a whole power", () => {
    assert.equal(integralOf(`x^${KEPT_ONE}`), "1/2*x^2");
    assert.equal(integralOf(`x^${KEPT_TWO}`), "1/3*x^3");
    assert.equal(integralOf("POWER(x,2)*SIN(x)"), integralOf(`POWER(x,${KEPT_TWO})*SIN(x)`));
    SHAPES.map((shape) => shape(KEPT_TWO)).forEach((body) => {
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#") && answersForTheBody(body, text), `${body}: ${String(text)}`);
    });
  });
});

const EXPONENT_PARTS = ["0.1", "0.2", "0.3", "0.7", "1.1", "2.2", "3"];

/** A whole number written as n + a + b − (a + b) or n·a/a in some order: exactly n, the engine's value as it rounds. */
function generatedExponent(random: Random): string {
  const [n, a, b] = [pick(random, ["1", "2", "3"]), pick(random, EXPONENT_PARTS), pick(random, EXPONENT_PARTS)];
  return pick(random, [`(${n}+${a}+${b}-${a}-${b})`, `(${a}+${n}-${a})`, `(${n}*${a}/${a})`, `(${a}*${n}/${a})`, `(${n}+${b}-${b})`]);
}

describe(`INTEG.TEXT's text has a value only where the body has one, for generated whole exponents (seed ${baseSeed})`, () => {
  it("for every shape that reads a power", () => {
    forTrials(baseSeed, SHAPES.length * 3, (random) => {
      const body = pick(random, SHAPES)(generatedExponent(random));
      const text = integralOf(body);
      if (typeof text !== "string" || text.startsWith("#")) return;
      assert.ok(answersForTheBody(body, text), `seed ${baseSeed}: ${body} answered ${text}`);
    });
  });
});
